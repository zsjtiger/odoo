import { onWillStart, proxy, xml } from "@odoo/owl";
import { MobilePage } from "@mobile_web/pages/shared/components/mobile_page";
import { mobilePageRegistry } from "@mobile_web/pages/shared/page_registry";
import { PAGE_KEYS } from "@mobile_web/pages/shared/page_keys";
import { MobileSelectSheet } from "@mobile_web/widgets/select_sheet/select_sheet";
import { useService } from "@web/core/utils/hooks";
import { browser } from "@web/core/services/browser/browser";
import { user } from "@web/core/services/user";
import { _t } from "@web/core/data/l10n/translation";

// 界面文字, 由 _t 包装并通过 i18n/*.po 翻译(模板中用 this.texts 引用)
const TEXTS = {
    name: _t("Name"),
    login: _t("Login"),
    email: _t("Email"),
    company: _t("Company"),
    loadFailed: _t("Failed to load, please try again"),
    preferences: _t("Preferences"),
    language: _t("Language"),
    timezone: _t("Time zone"),
    notifications: _t("Notification delivery"),
    unset: _t("Not set"),
    save: _t("Save preferences"),
    saving: _t("Saving…"),
    saved: _t("Preferences saved"),
    preferencesLoadFailed: _t("Could not load preferences."),
    saveFailed: _t("Could not save preferences. Please try again."),
};

const PREFERENCE_FIELDS = {
    lang: TEXTS.language,
    tz: TEXTS.timezone,
    notification_type: TEXTS.notifications,
};

const PREFERENCE_ICONS = { lang: "public", tz: "schedule", notification_type: "notifications" };

export class UserMyPage extends MobilePage {
    static components = { MobileSelectSheet };
    texts = TEXTS;
    orm = useService("orm");
    notification = useService("notification");
    state = proxy({
        rows: [],
        error: false,
        preferencesError: false,
        fields: [],
        saved: {},
        draft: {},
        selecting: null,
        saving: false,
    });

    static template = xml`
        <t t-name="mobile_web.UserMyPage">
            <div class="m_page m_my_page">
                <p t-if="this.state.error" class="m_error"><t t-esc="this.texts.loadFailed"/></p>
                <dl class="m_my_info" t-if="this.state.rows.length">
                    <div class="m_my_identity">
                        <dt class="visually-hidden"><t t-out="this.texts.name"/></dt>
                        <dd>
                            <span class="m_my_avatar" aria-hidden="true" t-att-data-initial="this.initial"/>
                            <h2><t t-out="this.state.rows[0].value"/></h2>
                        </dd>
                    </div>
                    <div t-foreach="this.state.rows.slice(1)" t-as="row" t-key="row.label" class="m_my_detail">
                        <dt><t t-out="row.label"/></dt>
                        <dd><t t-out="row.value || this.texts.unset"/></dd>
                    </div>
                </dl>
                <p t-if="this.state.preferencesError" class="m_error" role="alert">
                    <t t-out="this.texts.preferencesLoadFailed"/>
                </p>
                <section t-if="this.state.fields.length" class="m_my_preferences">
                    <h2><t t-out="this.texts.preferences"/></h2>
                    <div t-foreach="this.state.fields" t-as="field" t-key="field.name" class="m_my_preference">
                        <button type="button" class="m_my_preference_button" t-att-id="'m_my_' + field.name"
                                aria-haspopup="dialog" t-att-disabled="this.state.saving"
                                t-on-click="() => this.state.selecting = field">
                            <span class="m_my_preference_icon" aria-hidden="true">
                                <i class="oi" t-att-data-icon="field.icon"/>
                            </span>
                            <span class="m_my_preference_text">
                                <span class="m_my_preference_label"><t t-out="field.label"/></span>
                                <span class="m_my_preference_value"><t t-out="this.displayValue(field)"/></span>
                            </span>
                            <i class="oi m_my_chevron" data-icon="chevron_right" aria-hidden="true"/>
                        </button>
                    </div>
                    <div class="m_my_preference_footer">
                        <button type="button" class="btn btn-primary" t-att-disabled="this.state.saving or !this.hasChanges"
                                t-on-click="this.savePreferences">
                            <t t-out="this.state.saving ? this.texts.saving : this.texts.save"/>
                        </button>
                    </div>
                </section>
                <MobileSelectSheet t-if="this.state.selecting" title="this.state.selecting.label"
                                   options="this.state.selecting.options" selected="this.selected"
                                   onConfirm.bind="this.selectPreference" onClose.bind="this.closeSelector"/>
            </div>
        </t>
    `;

    setup() {
        onWillStart(() => this.load());
    }

    get initial() {
        return Array.from(this.state.rows[0]?.value.trim() || "")[0]?.toLocaleUpperCase() || "—";
    }

    async load() {
        try {
            const [record] = await this.orm.read("res.users", [user.userId], ["name", "login", "email", "company_id"]);
            this.state.rows = [
                { label: this.texts.name, value: record.name || "" },
                { label: this.texts.login, value: record.login || "" },
                { label: this.texts.email, value: record.email || "" },
                { label: this.texts.company, value: record.company_id ? record.company_id[1] : "" },
            ];
        } catch {
            this.state.error = true;
            return;
        }
        await this.loadPreferences();
    }

    async loadPreferences() {
        try {
            const names = Object.keys(PREFERENCE_FIELDS);
            const definition = await this.orm.call("res.users", "fields_get", [names], {
                attributes: ["selection", "required", "readonly"],
            });
            const fields = names.filter((name) => definition[name]?.selection?.length && !definition[name].readonly);
            if (!fields.length) {
                return;
            }
            const [record] = await this.orm.read("res.users", [user.userId], fields);
            this.state.saved = Object.fromEntries(fields.map((name) => [name, record[name] || false]));
            this.state.draft = { ...this.state.saved };
            this.state.fields = fields.map((name) => {
                const options = definition[name].selection.map(([id, label]) => ({ id, name: label }));
                if (!definition[name].required) {
                    options.unshift({ id: false, name: this.texts.unset });
                }
                return { name, label: PREFERENCE_FIELDS[name], icon: PREFERENCE_ICONS[name], options };
            });
        } catch {
            this.state.preferencesError = true;
        }
    }

    displayValue(field) {
        const value = this.state.draft[field.name];
        return field.options.find(({ id }) => id === value)?.name || value || this.texts.unset;
    }

    get selected() {
        const item = this.state.selecting.options.find(({ id }) => id === this.state.draft[this.state.selecting.name]);
        return item ? [item] : [];
    }

    closeSelector() {
        this.state.selecting = null;
    }

    selectPreference([item]) {
        this.state.draft[this.state.selecting.name] = item.id;
        this.closeSelector();
    }

    get changes() {
        return Object.fromEntries(Object.entries(this.state.draft).filter(([name, value]) => value !== this.state.saved[name]));
    }

    get hasChanges() {
        return Object.keys(this.changes).length > 0;
    }

    async savePreferences() {
        if (this.state.saving || !this.hasChanges) {
            return;
        }
        const changes = this.changes;
        this.state.saving = true;
        try {
            await this.orm.write("res.users", [user.userId], changes);
            this.state.saved = { ...this.state.draft };
            if ("lang" in changes || "tz" in changes) {
                browser.location.reload();
            } else {
                this.notification.add(this.texts.saved, { type: "success" });
            }
        } catch {
            this.notification.add(this.texts.saveFailed, { type: "danger" });
        } finally {
            this.state.saving = false;
        }
    }
}

mobilePageRegistry.add(PAGE_KEYS.MY, UserMyPage);
