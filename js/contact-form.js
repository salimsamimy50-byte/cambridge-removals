(function () {
  "use strict";

  const form = document.getElementById("contact-form");
  if (!form) return;

  const button = form.querySelector('button[type="submit"]');
  const status = document.getElementById("contact-submit-status");
  const error = document.getElementById("contact-submit-error");
  const success = document.getElementById("contact-submit-success");

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity() || button.disabled) return;

    error.hidden = true;
    status.textContent = "Sending your message…";
    button.disabled = true;

    try {
      await window.CambridgeFormSubmit.submit(form);
      form.reset();
      form.hidden = true;
      success.hidden = false;
      success.focus();
    } catch {
      status.textContent = "";
      error.hidden = false;
      error.focus();
      button.disabled = false;
    }
  });
})();
