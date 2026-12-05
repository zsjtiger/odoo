import { Component, onWillDestroy, t, useProps, xml } from "@odoo/owl";
import { _t } from "@web/core/data/l10n/translation";
import { evaluateExpr } from "@web/core/data/py_js/py";
import { Dialog } from "@web/core/dialogs/dialog/dialog";
import { SignatureViewer } from "@web/core/components/signature/signature_viewer";
import { useService } from "@web/core/utils/hooks";
import { imageUrl, url } from "@web/core/utils/urls";
import { fileTypeMagicWordMap } from "@web/views/fields/media/image/image_field";
import { FileUploader } from "@web/views/fields/file_handler";
import { fieldProps } from "@mobile_web/fields/field_utils";
import { mobileFieldRegistry } from "@mobile_web/views/registries";

function getBinaryContent(record, name) {
    const value = record.data[name];
    if (typeof value === "object") {
        return value?.content;
    }
    return record.isNew || record.changes?.[name] !== undefined ? value : undefined;
}

export class MobileSignatureField extends Component {
    static components = { SignatureViewer };
    static template = xml`
        <t t-name="mobile_web.MobileSignatureField">
            <div class="m_signature_field" t-if="!this.props.readonly or this.imageSrc">
                <SignatureViewer
                    defaultFont="this.options.default_font"
                    defaultName="this.defaultName"
                    height="this.height"
                    type="this.options.type === 'initial' ? 'initial' : 'signature'"
                    readonly="this.props.readonly"
                    update.bind="this.updateSignature"
                    url="this.imageSrc"
                    width="this.width"
                />
                <button t-if="this.imageSrc and !this.props.readonly" type="button"
                        class="btn btn-secondary" t-on-click="this.clearSignature">
                    Clear signature
                </button>
            </div>
        </t>
    `;
    props = useProps(fieldProps);

    get options() {
        try {
            return evaluateExpr(this.props.attrs.options || "{}") || {};
        } catch {
            return {};
        }
    }

    get width() {
        return Number(this.options.size?.[0] || this.props.attrs.width) || undefined;
    }

    get height() {
        return Number(this.options.size?.[1] || this.props.attrs.height) || undefined;
    }

    get defaultName() {
        const value = this.props.record.data[this.options.full_name];
        return (Array.isArray(value) ? value[1] : value) || "";
    }

    get imageSrc() {
        const { name, record, resModel } = this.props;
        const value = record.data[name];
        if (!value) {
            return "";
        }
        const content = getBinaryContent(record, name);
        if (content) {
            const format = fileTypeMagicWordMap[content[0]] || "png";
            return `data:image/${format};base64,${content}`;
        }
        return record.resId
            ? imageUrl(resModel, record.resId, this.options.preview_image || name, {
                unique: value.checksum,
            })
            : "";
    }

    updateSignature({ signatureImage }) {
        return this.props.onChange(signatureImage.split(",")[1]);
    }

    clearSignature() {
        return this.props.onChange(false);
    }
}

class MobilePdfPreview extends Component {
    static components = { Dialog };
    static template = xml`
        <t t-name="mobile_web.MobilePdfPreview">
            <Dialog title="this.props.title" fullscreen="true" footer="false" withBodyPadding="false"
                    bodyClass="'m_pdf_preview_body'">
                <iframe class="m_pdf_preview" t-att-title="this.props.title" t-att-src="this.viewerUrl"/>
            </Dialog>
        </t>
    `;
    props = useProps({
        close: t.function(),
        content: t.string().optional(),
        source: t.string().optional(),
        title: t.string(),
    });

    setup() {
        let source = this.props.source;
        if (this.props.content) {
            const bytes = Uint8Array.from(atob(this.props.content), (char) => char.charCodeAt(0));
            source = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
            onWillDestroy(() => URL.revokeObjectURL(source));
        }
        this.viewerUrl = `/web/static/lib/pdfjs/web/viewer.html?file=${encodeURIComponent(source)}#zoom=page-width`;
    }
}

export class MobilePdfField extends Component {
    static components = { FileUploader };
    static template = xml`
        <t t-name="mobile_web.MobilePdfField">
            <div class="m_pdf_actions" t-if="this.hasFile or !this.props.readonly">
                <button t-if="this.hasFile" type="button" class="btn btn-secondary"
                        t-on-click="this.openPreview">Preview PDF</button>
                <t t-if="!this.props.readonly">
                    <FileUploader acceptedFileExtensions="'.pdf,application/pdf'"
                                  onUploaded.bind="this.uploadPdf">
                        <t t-set-slot="toggler">
                            <button type="button" class="btn btn-secondary">
                                <t t-if="this.hasFile">Replace PDF</t>
                                <t t-else="">Upload PDF</t>
                            </button>
                        </t>
                    </FileUploader>
                    <button t-if="this.hasFile" type="button" class="btn btn-secondary"
                            t-on-click="this.clearPdf">Clear PDF</button>
                </t>
            </div>
        </t>
    `;
    props = useProps(fieldProps);
    dialog = useService("dialog");
    notification = useService("notification");

    get hasFile() {
        return Boolean(this.props.record.data[this.props.name]);
    }

    get filenameField() {
        const field = this.props.attrs.filename;
        return this.props.record.fields?.[field]?.type === "char" ? field : undefined;
    }

    openPreview() {
        const { name, record, resModel } = this.props;
        const content = getBinaryContent(record, name);
        const title = record.data[this.filenameField] || _t("PDF preview");
        const source = content ? undefined : url("/web/content", {
            model: resModel,
            field: name,
            id: record.resId,
            unique: record.data[name]?.checksum,
        });
        this.dialog.add(MobilePdfPreview, { content, source, title });
    }

    uploadPdf({ name, data, objectUrl }) {
        if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
        }
        if (!data || !atob(data.slice(0, 8)).startsWith("%PDF-")) {
            this.notification.add(_t("Please select a valid PDF file."), { type: "warning" });
            return;
        }
        return this.updatePdf(data, name);
    }

    clearPdf() {
        return this.updatePdf(false, false);
    }

    updatePdf(value, filename) {
        if (this.filenameField) {
            return this.props.record.update({
                [this.filenameField]: filename,
                [this.props.name]: value,
            });
        }
        return this.props.onChange(value);
    }
}

mobileFieldRegistry.add("signature", MobileSignatureField);
mobileFieldRegistry.add("pdf_viewer", MobilePdfField);
