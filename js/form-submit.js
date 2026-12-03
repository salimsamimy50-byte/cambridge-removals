
(function (global) {
  "use strict";

  function formPayload(form) {
    const payload = {};

    new FormData(form).forEach((value, name) => {
      if (!Object.prototype.hasOwnProperty.call(payload, name)) {
        payload[name] = value;
      } else if (Array.isArray(payload[name])) {
        payload[name].push(value);
      } else {
        payload[name] = [payload[name], value];
      }
    });

    return payload;
  }

  async function submit(form) {
    const action = new URL(form.action);

    if (
      action.protocol !== "https:" ||
      action.hostname !== "formsubmit.co" ||
      !action.pathname ||
      action.pathname.replace(/^\/+|\/+$/g, "").includes("/")
    ) {
      throw new Error("The email submission address is not configured correctly.");
    }

    const endpoint = `${action.origin}/ajax/${action.pathname.replace(/^\/+|\/+$/g, "")}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(formPayload(form)),
        signal: controller.signal
      });

      let result;

      try {
        result = await response.json();
      } catch {
        throw new Error("The email service returned an invalid response.");
      }

      if (!response.ok || !result || result.success !== true && result.success !== "true") {
        throw new Error(
          result && result.message
            ? result.message
            : "The email service did not confirm your enquiry."
        );
      }

      return result;
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("The email service took too long to respond. Please try again.");
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  global.CambridgeFormSubmit = { submit };
})(window);
