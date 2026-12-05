import { Component, proxy, t, useProps, xml } from "@odoo/owl";
import { BarcodeVideoScanner, isBarcodeScannerSupported } from "@web/core/components/barcode/barcode_video_scanner";
import { Dialog } from "@web/core/dialogs/dialog/dialog";
import { _t } from "@web/core/data/l10n/translation";
import { Domain } from "@web/core/data/domain";
import { evaluateExpr } from "@web/core/data/py_js/py";
import { useService } from "@web/core/utils/hooks";
import { fieldProps } from "@mobile_web/fields/field_utils";
import { getM2ODomain, makeNameSearch, Many2oneField } from "@mobile_web/fields/relational_fields";
import { mobileFieldRegistry } from "@mobile_web/views/registries";
import { MobileSelectSheet } from "@mobile_web/widgets/select_sheet/select_sheet";

class MobileBarcodeDialog extends Component {
    static components = { BarcodeVideoScanner, Dialog };
    static template = xml`
        <t t-name="mobile_web.MobileBarcodeDialog">
            <Dialog title.translate="Scan barcode" fullscreen="true" footer="false">
                <div class="m_barcode_camera" t-if="this.state.camera">
                    <BarcodeVideoScanner facingMode="'environment'" onResult.bind="this.submit"
                                         onError.bind="this.onCameraError"/>
                </div>
                <p t-if="this.state.cameraError" role="status" class="text-muted">
                    <t t-out="this.state.cameraError"/>
                </p>
                <form class="m_barcode_manual" t-on-submit.prevent="this.submitManual">
                    <label for="m_barcode_code">Barcode</label>
                    <input id="m_barcode_code" class="m_input" type="text" autocomplete="off"
                           autocapitalize="off" enterkeyhint="search" t-att-value="this.state.code"
                           t-on-input="(ev) => this.state.code = ev.target.value"/>
                    <button type="submit" class="btn btn-primary" t-att-disabled="!this.state.code.trim()">
                        Find record
                    </button>
                </form>
            </Dialog>
        </t>
    `;
    props = useProps({ close: t.function(), onResult: t.function() });
    state = proxy({ camera: isBarcodeScannerSupported(), cameraError: "", code: "" });

    onCameraError(error) {
        this.state.camera = false;
        this.state.cameraError = error.message;
    }

    submitManual() {
        this.submit(this.state.code);
    }

    submit(code) {
        if (this.submitted || !code.trim()) {
            return;
        }
        this.submitted = true;
        this.props.close();
        this.props.onResult(code.trim());
    }
}

export class MobileMany2oneBarcodeField extends Component {
    static components = { Many2oneField, MobileSelectSheet };
    static template = xml`
        <t t-name="mobile_web.MobileMany2oneBarcodeField">
            <div class="m_barcode_field">
                <Many2oneField t-props="this.props"/>
                <button t-if="!this.props.readonly" type="button" class="btn btn-secondary m_barcode_button"
                        aria-haspopup="dialog" title="Scan barcode" aria-label="Scan barcode"
                        t-att-disabled="this.state.pending" t-on-click="this.openScanner">
                    <i class="oi" data-icon="barcode_scanner" aria-hidden="true"/>
                    <span>Scan</span>
                </button>
            </div>
            <MobileSelectSheet t-if="this.state.matches" title.translate="Choose matching record"
                               options="this.state.matches" onConfirm.bind="this.choose" onClose.bind="this.closeMatches"/>
        </t>
    `;
    props = useProps(fieldProps);
    orm = useService("orm");
    dialog = useService("dialog");
    notification = useService("notification");
    state = proxy({ matches: null, pending: false });

    openScanner() {
        this.dialog.add(MobileBarcodeDialog, { onResult: (code) => this.find(code) });
    }

    async find(code) {
        this.state.pending = true;
        try {
            const { field, record, attrs, name } = this.props;
            const current = record.data[name];
            const model = field.relation;
            const context = record.context || {};
            const options = attrs.options ? evaluateExpr(attrs.options) : {};
            const barcodeField = options?.barcode_field || "barcode";
            const domain = getM2ODomain(field, record, attrs.domain || field.domain, true);
            const definition = await this.orm.call(model, "fields_get", [[barcodeField]], {
                attributes: ["type"],
                context,
            });
            let matches = [];
            if (["char", "text"].includes(definition[barcodeField]?.type)) {
                const rows = await this.orm.searchRead(
                    model,
                    Domain.and([domain, [[barcodeField, "=", code]]]).toList(),
                    ["display_name"],
                    { context, limit: 30 }
                );
                matches = rows.map(({ id, display_name }) => ({ id, name: display_name }));
            }
            if (!matches.length) {
                matches = await makeNameSearch(this.orm, model, context)(code, domain);
            }
            if (this.props.readonly || record !== this.props.record || current !== record.data[name]) {
                return;
            }
            if (matches.length === 1) {
                await this.choose(matches);
            } else if (matches.length) {
                this.state.matches = matches;
            } else {
                this.notification.add(_t("No matching record was found for this barcode."), { type: "warning" });
            }
        } catch {
            this.notification.add(_t("Could not look up the barcode. Please try again."), { type: "danger" });
        } finally {
            this.state.pending = false;
        }
    }

    async choose([item]) {
        this.closeMatches();
        if (item && !this.props.readonly) {
            await this.props.onChange([item.id, item.name]);
        }
    }

    closeMatches() {
        this.state.matches = null;
    }
}

mobileFieldRegistry.add("many2one_barcode", MobileMany2oneBarcodeField);
