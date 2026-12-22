package com.luxurywristbrand.erp;

import com.google.androidbrowserhelper.locationdelegation.LocationDelegationExtraCommandHandler;
import com.google.androidbrowserhelper.trusted.DelegationService;

/**
 * Chrome's link to this app. Notifications come from DelegationService; the handler below adds location.
 * The app declares Android location permission, so Chrome asks the app (not its own site setting) when an
 * ERP page wants the location. Without the handler Chrome answers "blocked" whatever the phone settings say.
 */
public final class ErpDelegationService extends DelegationService {
    public ErpDelegationService() {
        registerExtraCommandHandler(new LocationDelegationExtraCommandHandler());
    }
}
