import { Component, markup, proxy, signal, t, useProps, xml } from "@odoo/owl";
import { mobileFieldRegistry } from "@mobile_web/views/registries";
import { fieldProps, displayOrEmpty } from "@mobile_web/fields/field_utils";
import { MobileSelectSheet } from "@mobile_web/widgets/select_sheet/select_sheet";
import { PickerButton } from "@mobile_web/widgets/picker/picker";
import { Switch } from "@mobile_web/widgets/switch/switch";
import { fieldTexts } from "@mobile_web/core/texts";
import { sanitizeHtml } from "@mobile_web/fields/html_sanitize";
import { deserializeDate, deserializeDateTime, serializeDateTime } from "@web/core/data/l10n/dates";
import { formatDate, formatDateTime, formatFloat, formatInteger, formatMonetary } from "@web/views/fields/formatters";
import { InvalidNumberError, parseFloat, parseInteger } from "@web/views/fields/parsers";
import { useInputField } from "@web/views/fields/input_field_hook";
import { evaluateExpr } from "@web/core/data/py_js/py";
import { HtmlField as WebHtmlField, htmlField } from "@html_editor/fields/html_field";
import { Dialog } from "@web/core/dialogs/dialog/dialog";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/data/l10n/translation";
import { FieldRecordAdapter } from "@mobile_web/fields/field_record";

// -----------------------------------------------------------------------------
// char / email / url / phone
// -----------------------------------------------------------------------------

const LINK_PREFIX = { email: "mailto:", url: "", phone: "tel:" };
const INPUT_TYPE = { email: "email", url: "url", phone: "tel", char: "text" };

export class CharField extends Component {
    static template = xml`
        <t t-name="mobile_web.CharField">
            <t t-if="this.props.readonly">
                <a t-if="this.linkHref" class="m_field_value m_field_link" t-att-href="this.linkHref"><t t-esc="this.displayValue"/></a>
                <span t-else="" class="m_field_value"><t t-esc="this.displayValue"/></span>
            </t>
            <input t-else="" t-ref="this.input" class="m_input" t-att-type="this.inputType" t-att-value="this.displayValue"
                   t-att-placeholder="this.props.attrs.placeholder or ''"
                   t-att-inputmode="this.inputMode" enterkeyhint="done" autocomplete="off"/>
        </t>
    `;
    props = useProps(fieldProps);
    input = signal.ref();

    setup() {
        // 输入/提交/校验由 web 的 useInputField 处理, 与桌面端保持一致
        useInputField({
            ref: this.input,
            getValue: () => this.displayValue,
            parse: (raw) => this.parse(raw),
        });
    }

    get value() {
        return this.props.record.data[this.props.name];
    }
    get displayValue() {
        return displayOrEmpty(this.value);
    }
    parse(raw) {
        return raw.trim() || false;
    }
    get linkHref() {
        const prefix = LINK_PREFIX[this.props.attrs.widget];
        return prefix !== undefined && this.value ? prefix + this.value : null;
    }
    get inputType() {
        return INPUT_TYPE[this.props.attrs.widget] || "text";
    }
    get inputMode() {
        return this.props.attrs.widget === "phone" ? "tel" : undefined;
    }
}
mobileFieldRegistry.add("char", CharField);
mobileFieldRegistry.add("email", CharField);
mobileFieldRegistry.add("url", CharField);
mobileFieldRegistry.add("phone", CharField);

// -----------------------------------------------------------------------------
// text / html
// -----------------------------------------------------------------------------

export class TextField extends Component {
    static template = xml`
        <t t-name="mobile_web.TextField">
            <p t-if="this.props.readonly" class="m_field_value m_field_multiline"><t t-esc="this.displayValue"/></p>
            <textarea t-else="" class="m_input m_textarea" rows="3" t-att-value="this.displayValue"
                      t-att-placeholder="this.props.attrs.placeholder or ''" t-on-change="this.onInput"></textarea>
        </t>
    `;
    props = useProps(fieldProps);

    get displayValue() {
        return displayOrEmpty(this.props.record.data[this.props.name]);
    }
    onInput(ev) {
        this.props.onChange(ev.target.value || false);
    }
}
mobileFieldRegistry.add("text", TextField);

class MobileHtmlEditor extends Component {
    static components = { Dialog, WebHtmlField };
    static template = xml`
        <t t-name="mobile_web.MobileHtmlEditor">
            <Dialog title="this.props.title" fullscreen="true">
                <div class="m_rich_text_editor">
                    <WebHtmlField t-props="this.editorProps"/>
                </div>
                <t t-set-slot="footer">
                    <button type="button" class="btn btn-primary" t-att-disabled="this.state.applying"
                            t-on-click="this.apply">Apply</button>
                    <button type="button" class="btn btn-secondary" t-att-disabled="this.state.applying"
                            t-on-click="this.props.close">Cancel</button>
                </t>
            </Dialog>
        </t>
    `;
    props = useProps({
        title: t.string(),
        name: t.string(),
        field: t.object(),
        attrs: t.object(),
        resModel: t.string(),
        resId: t.number(),
        value: t.string(),
        close: t.function(),
        onApply: t.function(),
    });
    notification = useService("notification");
    state = proxy({ applying: false, data: {} });

    setup() {
        const { name, field, resModel, resId, value } = this.props;
        this.state.data[name] = value;
        this.record = new FieldRecordAdapter({
            getRecord: () => ({
                data: this.state.data,
                fields: { [name]: field },
                resId,
                isNew: !resId,
            }),
            onFieldChange: (key, html) => { this.state.data[key] = html; },
            resModel,
        });
    }

    get editorProps() {
        const { attrs, name } = this.props;
        const options = {
            ...(attrs.options ? evaluateExpr(attrs.options) : {}),
            allowAttachmentCreation: false,
            allowMediaDocuments: false,
            allowVideo: false,
            collaborative: false,
            embedded_components: false,
        };
        return { ...htmlField.extractProps({ attrs, options, viewType: "form" }), name, record: this.record };
    }

    async apply() {
        if (this.state.applying) {
            return;
        }
        this.state.applying = true;
        try {
            await this.record.flushEditorChanges();
            if (this.state.data[this.props.name] !== this.props.value) {
                await this.props.onApply(this.state.data[this.props.name]);
            }
            this.props.close();
        } catch {
            this.notification.add(_t("Could not apply the rich text changes."), { type: "danger" });
        } finally {
            this.state.applying = false;
        }
    }
}

/** 表单在全屏编辑富文本，列表和看板继续显示纯文本。 */
export class HtmlField extends Component {
    texts = fieldTexts;
    dialog = useService("dialog");
    static template = xml`
        <t t-name="mobile_web.HtmlField">
            <p t-if="this.props.compact" class="m_field_value m_field_multiline"><t t-esc="this.plainText"/></p>
            <t t-else="">
                <div t-if="this.html" class="m_field_html"><t t-out="this.content"/></div>
                <span t-elif="this.props.readonly" class="m_field_value m_field_empty"><t t-esc="this.texts.none"/></span>
                <button t-if="!this.props.readonly" type="button" class="btn btn-secondary"
                        aria-haspopup="dialog" t-on-click="this.openEditor">Edit rich text</button>
            </t>
        </t>
    `;
    props = useProps(fieldProps);

    openEditor() {
        const { name, field, attrs, record, resModel } = this.props;
        this.dialog.add(MobileHtmlEditor, {
            title: attrs.string || field.string || _t("Edit rich text"),
            name,
            field,
            attrs,
            resModel,
            resId: record.resId > 0 ? record.resId : 0,
            value: this.rawValue,
            onApply: (value) => this.props.onChange(value),
        });
    }

    get rawValue() {
        return this.props.record.data[this.props.name] || "";
    }
    /** 清理后的 html 字符串, 为空时不展示富文本区域 */
    get html() {
        return sanitizeHtml(this.rawValue);
    }
    get content() {
        return markup(this.html);
    }
    get plainText() {
        if (!this.rawValue) {
            return "";
        }
        return new DOMParser().parseFromString(sanitizeHtml(this.rawValue), "text/html").body.textContent.trim();
    }
}
mobileFieldRegistry.add("html", HtmlField);

// -----------------------------------------------------------------------------
// integer / float / monetary
// -----------------------------------------------------------------------------

/** 相对运算的写法, 如 "+=2", "*= 3" */
const R_RELATIVE_OPERATION = /^[+\-*/]\s*=/;

export class NumberField extends Component {
    static template = xml`
        <t t-name="mobile_web.NumberField">
            <span t-if="this.props.readonly" class="m_field_value m_field_number"><t t-esc="this.displayValue"/></span>
            <input t-else="" t-ref="this.input" class="m_input m_input_number" type="text" t-att-inputmode="this.inputMode"
                   t-att-value="this.editValue" t-att-placeholder="this.props.attrs.placeholder or ''" enterkeyhint="done"/>
        </t>
    `;
    props = useProps(fieldProps);
    input = signal.ref();

    setup() {
        // 千分位等输入的解析规则与桌面端一致
        useInputField({
            ref: this.input,
            getValue: () => this.editValue,
            parse: (raw) => this.parse(raw),
        });
    }

    get inputMode() {
        return this.props.field.type === "integer" ? "numeric" : "decimal";
    }
    get value() {
        const value = this.props.record.data[this.props.name];
        return value === undefined ? false : value;
    }
    get displayValue() {
        if (this.value === false) {
            return "";
        }
        if (this.props.field.type === "integer") {
            return formatInteger(this.value);
        }
        if (this.props.field.type === "monetary") {
            const currency = this.props.record.data[this.props.attrs.currency_field || "currency_id"];
            return formatMonetary(this.value, { currencyId: currency ? currency[0] : undefined });
        }
        return formatFloat(this.value);
    }
    /** 编辑时显示不带货币符号的数值 */
    get editValue() {
        if (this.value === false) {
            return "";
        }
        return this.props.field.type === "integer" ? formatInteger(this.value) : formatFloat(this.value);
    }
    parse(raw) {
        if (raw.trim() === "") {
            return false;
        }
        // 相对运算(如 +=2) 需要当前值与 Operation 对象, 移动端 v1 不支持, 直接视为无效输入
        if (R_RELATIVE_OPERATION.test(raw.trim())) {
            throw new InvalidNumberError(raw);
        }
        return this.props.field.type === "integer" ? parseInteger(raw) : parseFloat(raw);
    }
}
mobileFieldRegistry.add("integer", NumberField);
mobileFieldRegistry.add("float", NumberField);
mobileFieldRegistry.add("monetary", NumberField);

// -----------------------------------------------------------------------------
// boolean (开关)
// -----------------------------------------------------------------------------

export class BooleanField extends Component {
    texts = fieldTexts;
    static components = { Switch };
    static template = xml`
        <t t-name="mobile_web.BooleanField">
            <span t-if="this.props.readonly" class="m_field_value"><t t-esc="this.label"/></span>
            <Switch t-else="" checked="!!this.props.record.data[this.props.name]" label="this.label" onChange="this.onInput"/>
        </t>
    `;
    props = useProps(fieldProps);

    get label() {
        return this.props.record.data[this.props.name] ? this.texts.yes : this.texts.no;
    }
    // 作为子组件的回调传递, 使用箭头函数保持 this
    onInput = (checked) => {
        this.props.onChange(checked);
    };
}
mobileFieldRegistry.add("boolean", BooleanField);
// boolean_toggle: 桌面端的开关, 移动端的 boolean 本身就是开关
mobileFieldRegistry.add("boolean_toggle", BooleanField);

// -----------------------------------------------------------------------------
// selection (底部弹层选择)
// -----------------------------------------------------------------------------

export class SelectionField extends Component {
    texts = fieldTexts;
    static components = { MobileSelectSheet, PickerButton };
    static template = xml`
        <t t-name="mobile_web.SelectionField">
            <span t-if="this.props.readonly" class="m_field_value"><t t-esc="this.label"/></span>
            <t t-else="">
                <PickerButton value="this.hasValue ? this.label : false" placeholder="this.texts.select" onClick="this.openSheet"/>
                <MobileSelectSheet t-if="this.state.open" title="this.props.field.string"
                    options="this.options" selected="this.currentIds"
                    onConfirm="this.onConfirm" onClose="this.close"/>
            </t>
        </t>
    `;
    props = useProps(fieldProps);
    state = proxy({ open: false });

    get currentValue() {
        return this.props.record.data[this.props.name];
    }
    get hasValue() {
        return this.currentValue !== false && this.currentValue !== undefined;
    }
    get options() {
        return (this.props.field.selection || []).map(([value, label]) => ({ id: value, name: label }));
    }
    get currentIds() {
        return this.hasValue ? [{ id: this.currentValue, name: this.label }] : [];
    }
    get label() {
        const option = this.options.find((o) => o.id === this.currentValue);
        return option ? option.name : displayOrEmpty(this.currentValue);
    }
    openSheet = () => {
        this.state.open = true;
    };
    close = () => {
        this.state.open = false;
    };
    onConfirm = (selected) => {
        this.props.onChange(selected.length ? selected[0].id : false);
        this.close();
    };
}
mobileFieldRegistry.add("selection", SelectionField);

// -----------------------------------------------------------------------------
// date / datetime (原生日期控件)
// -----------------------------------------------------------------------------

export class DateField extends Component {
    static template = xml`
        <t t-name="mobile_web.DateField">
            <span t-if="this.props.readonly" class="m_field_value"><t t-esc="this.displayValue"/></span>
            <input t-else="" class="m_input m_input_date" type="date" t-att-value="this.props.record.data[this.props.name] or ''" t-on-change="this.onInput"/>
        </t>
    `;
    props = useProps(fieldProps);

    get displayValue() {
        const value = this.props.record.data[this.props.name];
        return value ? formatDate(deserializeDate(value)) : "";
    }
    onInput(ev) {
        this.props.onChange(ev.target.value || false);
    }
}
mobileFieldRegistry.add("date", DateField);

export class DateTimeField extends Component {
    static template = xml`
        <t t-name="mobile_web.DateTimeField">
            <span t-if="this.props.readonly" class="m_field_value"><t t-esc="this.displayValue"/></span>
            <input t-else="" class="m_input m_input_datetime" type="datetime-local" t-att-value="this.inputValue" t-on-change="this.onInput"/>
        </t>
    `;
    props = useProps(fieldProps);

    get displayValue() {
        const value = this.props.record.data[this.props.name];
        return value ? formatDateTime(deserializeDateTime(value)) : "";
    }
    /** 服务端为 UTC 字符串, 输入框使用本地时间 */
    get inputValue() {
        const value = this.props.record.data[this.props.name];
        return value ? deserializeDateTime(value).toFormat("yyyy-LL-dd'T'HH:mm") : "";
    }
    onInput(ev) {
        if (!ev.target.value) {
            this.props.onChange(false);
            return;
        }
        const local = luxon.DateTime.fromFormat(ev.target.value, "yyyy-LL-dd'T'HH:mm");
        this.props.onChange(serializeDateTime(local));
    }
}
mobileFieldRegistry.add("datetime", DateTimeField);

// -----------------------------------------------------------------------------
// fallback: 未实现的字段类型只读展示, 不影响整个表单
// -----------------------------------------------------------------------------

export class FallbackField extends Component {
    static template = xml`
        <span class="m_field_value"><t t-esc="this.displayValue"/></span>
    `;
    props = useProps(fieldProps);

    get displayValue() {
        const value = this.props.record.data[this.props.name];
        if (Array.isArray(value)) {
            return value.map((pair) => (Array.isArray(pair) ? pair[1] : pair)).join(", ");
        }
        return displayOrEmpty(value);
    }
}
mobileFieldRegistry.add("fallback", FallbackField);
