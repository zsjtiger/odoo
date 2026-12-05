import { Component, proxy, useProps, xml } from "@odoo/owl";
import { AIFieldSelectorHtmlField, aiFieldSelectorHtmlField } from "@ai/core/html_editor/fields/ai_field_selector_html_field";
import { AiPrompt } from "@ai/ai_prompt/ai_prompt";
import { AiPromptField, aiPrompt } from "@ai/ai_prompt/ai_prompt_field";
import { AiJsonSchema } from "@ai/ai_json_schema/ai_json_schema";
import { htmlField } from "@html_editor/fields/html_field";
import { fieldProps } from "@mobile_web/fields/field_utils";
import { normalizeFromServer } from "@mobile_web/views/record_model";
import { mobileFieldRegistry } from "@mobile_web/views/registries";
import { _t } from "@web/core/data/l10n/translation";
import { evaluateExpr } from "@web/core/data/py_js/py";
import { useService } from "@web/core/utils/hooks";

const COMPUTED_WIDGETS = [
    "boolean", "char", "date", "datetime", "float", "html", "integer", "many2many_tags",
    "many2many_tags_avatar", "many2one", "many2one_avatar", "monetary", "selection", "text",
];

function fieldOptions(attrs) {
    return attrs.options ? evaluateExpr(attrs.options) : {};
}

function desktopProps(props, definition, options = {}) {
    return {
        ...definition.extractProps({ attrs: props.attrs, options, viewType: "form" }),
        name: props.name,
        record: props.record,
        readonly: props.readonly,
    };
}

const mobileEditorOptions = {
    allowAttachmentCreation: false,
    allowMediaDocuments: false,
    allowVideo: false,
    embedded_components: false,
};

class MobileAiComputedField extends Component {
    static template = xml`
        <t t-name="mobile_ai.ComputedField">
            <div class="m_ai_field">
                <t t-component="this.editor" t-props="this.editorProps"/>
                <button t-if="this.canCompute" class="btn btn-secondary m_ai_compute" type="button"
                        t-att-disabled="this.state.pending" t-on-click="this.compute">
                    <t t-if="this.state.pending">Generating…</t>
                    <t t-else="">Generate with AI</t>
                </button>
            </div>
        </t>
    `;
    props = useProps(fieldProps);
    orm = useService("orm");
    notification = useService("notification");
    state = proxy({ pending: false });

    get editor() {
        const { widget } = this.props.attrs;
        const type = widget?.startsWith("ai_") ? widget.slice(3) : this.props.field.type;
        if (type === "html" && !this.props.readonly) {
            return htmlField.component;
        }
        return mobileFieldRegistry.get(type === "many2many" ? "many2many_tags" : type);
    }

    get editorProps() {
        if (this.editor === htmlField.component) {
            return desktopProps(this.props, htmlField, {
                ...fieldOptions(this.props.attrs),
                ...mobileEditorOptions,
            });
        }
        return this.props;
    }

    get canCompute() {
        return !this.props.readonly && !this.props.field.readonly && Boolean(this.props.field.ai);
    }

    async compute() {
        if (!this.canCompute || this.state.pending) {
            return;
        }
        const { record, field, name, resModel } = this.props;
        this.state.pending = true;
        try {
            await record.flushEditorChanges();
            const currentRecord = record.getRecord();
            const previousValue = record.data[name];
            const currentId = record.resId;
            const result = await this.orm.call(resModel, "get_ai_field_value", [
                currentId > 0 ? currentId : [],
                name,
                record.getChanges(),
            ], { context: record.context });
            let value = result;
            if (field.type === "many2many") {
                // The AI endpoint returns a SET command, while mobile widgets use [id, name] pairs.
                const ids = result?.[0]?.[2] || [];
                const rows = ids.length ? await this.orm.read(field.relation, ids, ["display_name"], {
                    context: record.context,
                }) : [];
                const names = new Map(rows.map(({ id, display_name }) => [id, display_name]));
                value = ids.map((id) => [id, names.get(id) ?? null]);
            }
            // A delayed response must not overwrite a manual edit or a reloaded/discarded record.
            if (record.getRecord() === currentRecord && record.resId === currentId &&
                record.data[name] === previousValue && this.canCompute) {
                await this.props.onChange(normalizeFromServer(field, value));
            }
        } catch (error) {
            const unresolved = error.exceptionName === "odoo.addons.ai.utils.ai_fields_tools.UnresolvedQuery";
            this.notification.add(
                unresolved ? error.data.message : _t("Could not generate a value. Please try again."),
                { type: unresolved ? "warning" : "danger" }
            );
        } finally {
            this.state.pending = false;
        }
    }
}

class MobileAiPrompt extends AiPrompt {
    static template = "mobile_ai.Prompt";

    insertField() {
        this.editor?.editable.focus();
        this.editor?.shared.AIFieldSelector.open();
    }

    insertRecords() {
        this.editor?.editable.focus();
        this.editor?.shared.AIRecordsSelector.open();
    }
}

class MobileAiPromptField extends AiPromptField {
    static components = { AiPrompt: MobileAiPrompt };
}

class MobileAiFieldSelector extends AIFieldSelectorHtmlField {
    static template = "mobile_ai.FieldSelector";

    insertField() {
        this.editor?.editable.focus();
        this.editor?.shared.AIFieldSelector.open();
    }
}

class MobileAiEditor extends Component {
    static template = xml`
        <t t-name="mobile_ai.Editor">
            <div class="m_ai_editor">
                <t t-component="this.editor" t-props="this.editorProps"/>
            </div>
        </t>
    `;
    props = useProps(fieldProps);

    get definition() {
        return this.props.attrs.widget === "ai_prompt" ? aiPrompt : aiFieldSelectorHtmlField;
    }

    get editor() {
        if (this.props.readonly && this.definition === aiFieldSelectorHtmlField) {
            return mobileFieldRegistry.get("html");
        }
        return this.definition === aiPrompt ? MobileAiPromptField : MobileAiFieldSelector;
    }

    get editorProps() {
        if (this.props.readonly && this.definition === aiFieldSelectorHtmlField) {
            return this.props;
        }
        const options = fieldOptions(this.props.attrs);
        return desktopProps(this.props, this.definition, this.definition === aiPrompt ? options : {
            ...options,
            ...mobileEditorOptions,
        });
    }
}

class MobileAiJsonSchema extends Component {
    static components = { AiJsonSchema };
    static template = xml`
        <t t-name="mobile_ai.JsonSchema">
            <pre t-if="this.props.readonly" class="m_ai_schema_readonly"><t t-out="this.value"/></pre>
            <div t-else="" class="m_ai_schema">
                <AiJsonSchema record="this.props.record" name="this.props.name"/>
            </div>
        </t>
    `;
    props = useProps(fieldProps);

    get value() {
        return this.props.record.data[this.props.name] || "";
    }
}

for (const name of COMPUTED_WIDGETS) {
    mobileFieldRegistry.add(`ai_${name}`, MobileAiComputedField);
}
mobileFieldRegistry.add("ai_prompt", MobileAiEditor);
mobileFieldRegistry.add("ai_field_selector_html_field", MobileAiEditor);
mobileFieldRegistry.add("ai_json_schema", MobileAiJsonSchema);
