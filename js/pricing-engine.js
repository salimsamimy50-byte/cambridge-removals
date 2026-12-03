(function (global) {
  "use strict";

  function calculateQuotation() {
    return {
      available: false,
      estimatedTotal: null,
      fixedPriceEligible: false,
      routeVerified: false,
      warnings: [
        "Automated estimates are disabled. The move must be reviewed manually before a quotation is confirmed."
      ]
    };
  }

  global.CambridgeRemovalsPricingEngine = { calculateQuotation };
})(window);
