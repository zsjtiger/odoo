import { Component, xml, onWillDestroy } from "@odoo/owl";
import { render } from "@web/core/owl/utils";
import { useService } from "@web/core/utils/hooks";

import { MobileNotifications } from "@mobile_web/layout/notifications/notifications";
import { router } from "@mobile_web/core/browser/router";
import { envOf } from "@mobile_web/core/env";


export class MobileNavBar extends Component {
    static template = xml`
        <t t-name="mobile_web.MobileNavBar">
          <div class="m_navbar">
            <button t-if="this.showBack" type="button" class="m_navbar_back" aria-label="Back"
                    t-on-click="this.onBackClick">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor"
                          stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            </button>
            <div class="m_navbar_title">
                <t t-if="this.renderInfo.title" t-esc="this.renderInfo.title"/>
            </div>
            <div class="m_navbar_actions">
                <MobileNotifications/>
                <button type="button" class="m_navbar_return_home"
                        aria-label="Home" t-on-click="this.onReturnHomeClick">
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"
                              fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>
                    </svg>
                </button>
            </div>
          </div>
        </t>
    `;
    static components = { MobileNotifications };

    setup() {
        this.renderInfo = {};
        this.mobileActionService = useService("mobileAction");
        
        this.onTitleUpdate = ({detail: info}) => {
            this.renderInfo = Object.assign(this.renderInfo, info);
            render(this);
        };

        envOf(this).bus.addEventListener("NAVBAR_TITLE:UPDATE", this.onTitleUpdate);
        onWillDestroy(() => {
            envOf(this).bus.removeEventListener("NAVBAR_TITLE:UPDATE", this.onTitleUpdate);
        });
    }

    get showBack() {
        return Boolean(router.current.action && router.current.action !== "home");
    }

    onBackClick() {
        return this.mobileActionService.goBack();
    }

    onReturnHomeClick() {
        this.mobileActionService.doAction("home");
    }
}
