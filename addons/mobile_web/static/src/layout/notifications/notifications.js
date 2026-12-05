import { Component, onMounted, proxy, t, useProps, xml } from "@odoo/owl";
import { Dialog } from "@web/core/dialogs/dialog/dialog";
import { _t } from "@web/core/data/l10n/translation";
import { formatDateTime } from "@web/core/data/l10n/dates";
import { useService } from "@web/core/utils/hooks";
import { envOf } from "@mobile_web/core/env";

class MobileNotificationsDialog extends Component {
    static components = { Dialog };
    static template = xml`
        <t t-name="mobile_web.MobileNotificationsDialog">
            <Dialog title.translate="Notifications" fullscreen="true" footer="false">
                <div class="m_notifications">
                    <t t-if="this.tab">
                        <div class="m_notifications_filters" role="group" aria-label="Filter notifications">
                            <button type="button" class="btn" t-att-class="this.state.unread ? 'btn-primary' : 'btn-secondary'"
                                    t-att-aria-pressed="this.state.unread" t-on-click="() => this.setUnread(true)">Unread</button>
                            <button type="button" class="btn" t-att-class="this.state.unread ? 'btn-secondary' : 'btn-primary'"
                                    t-att-aria-pressed="!this.state.unread" t-on-click="() => this.setUnread(false)">All</button>
                        </div>
                        <p t-if="this.state.error" role="alert" class="text-danger">Could not load notifications.</p>
                        <p t-elif="!this.messages.length and !this.loading" class="text-muted">No notifications to show.</p>
                        <ul t-if="this.messages.length" class="m_notifications_list">
                            <li t-foreach="this.messages" t-as="message" t-key="message.id" class="m_notification_item"
                                t-att-class="{'is-unread': message.needaction}">
                                <div class="m_notification_meta">
                                    <strong t-out="this.title(message)"/>
                                    <time t-if="message.date" t-out="this.formatDate(message.date)"/>
                                </div>
                                <div class="m_notification_body" t-out="message.body"/>
                                <button t-if="message.needaction" type="button" class="btn btn-secondary"
                                        t-att-disabled="this.state.marking[message.id]"
                                        t-on-click="() => this.markRead(message)">Mark as read</button>
                            </li>
                        </ul>
                        <p t-if="this.loading" role="status" class="text-muted">Loading notifications…</p>
                        <button t-elif="this.canLoadMore" type="button" class="btn btn-secondary"
                                t-on-click="this.load">Load more</button>
                    </t>
                    <t t-else="">
                        <p class="text-muted">Your notifications are delivered by email.</p>
                        <button type="button" class="btn btn-secondary" t-on-click="this.openPreferences">
                            Open preferences
                        </button>
                    </t>
                </div>
            </Dialog>
        </t>
    `;
    props = useProps({ close: t.function(), store: t.object() });
    action = useService("mobileAction");
    notification = useService("notification");
    state = proxy({ unread: true, error: false, marking: {} });

    setup() {
        onMounted(() => this.load());
    }

    get tab() {
        return this.props.store.messagingMenu.notificationTab;
    }

    get filter() {
        return this.state.unread ? this.tab?.defaultFilter : undefined;
    }

    get messages() {
        const messages = this.tab?.sortedMessages || [];
        return this.filter ? messages.filter((message) => this.filter.includesMessage(message)) : messages;
    }

    get loading() {
        return this.tab?.getLoadStatus(this.filter) === "loading";
    }

    get canLoadMore() {
        return ["new", "idle"].includes(this.tab?.getLoadStatus(this.filter));
    }

    title(message) {
        return message.subject || message.thread?.displayName || message.author_id?.name || _t("Notification");
    }

    formatDate(value) {
        return formatDateTime(value);
    }

    setUnread(value) {
        this.state.unread = value;
        return this.load();
    }

    async load() {
        this.state.error = false;
        try {
            await this.tab?.loadMore({ filter: this.filter });
        } catch {
            this.state.error = true;
        }
    }

    async markRead(message) {
        if (this.state.marking[message.id]) {
            return;
        }
        this.state.marking[message.id] = true;
        try {
            await message.setDone();
        } catch {
            this.notification.add(_t("Could not mark the notification as read."), { type: "danger" });
        } finally {
            delete this.state.marking[message.id];
        }
    }

    openPreferences() {
        this.props.close();
        this.action.doAction("my");
    }
}

export class MobileNotifications extends Component {
    static template = xml`
        <t t-name="mobile_web.MobileNotifications">
            <button t-if="this.store?.self_user" type="button" class="m_navbar_notifications"
                    aria-label="Notifications" aria-haspopup="dialog" t-on-click="this.open">
                <i class="oi" data-icon="notifications" aria-hidden="true"/>
                <span t-if="this.counter" class="m_navbar_notification_badge"
                      t-out="this.counter > 99 ? '99+' : this.counter"/>
            </button>
        </t>
    `;
    dialog = useService("dialog");
    store = envOf(this).services["mail.store"];

    get counter() {
        return this.store?.messagingMenu?.notificationTab?.counter || 0;
    }

    open() {
        this.dialog.add(MobileNotificationsDialog, { store: this.store });
    }
}
