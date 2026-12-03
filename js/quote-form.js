(function () {
  "use strict";

  const form = document.getElementById("quote-wizard");
  if (!form) return;

  const steps = Array.from(form.querySelectorAll(".form-step"));
  const progressItems = Array.from(form.querySelectorAll(".quote-progress li"));
  const backButton = document.getElementById("quote-back");
  const nextButton = document.getElementById("quote-next");
  const submitButton = document.getElementById("quote-submit");
  const status = document.getElementById("quote-step-status");
  const submitStatus = document.getElementById("quote-submit-status");
  const submitError = document.getElementById("quote-submit-error");
  const submitSuccess = document.getElementById("quote-submit-success");
  const itemsError = document.getElementById("items-error");
  let currentStep = 1;
  let submitting = false;

  function valueOf(name) {
    const field = form.elements.namedItem(name);
    if (!field || typeof field.value !== "string") return "";
    return field.value.trim();
  }

  function getSelectedServices() {
    return Array.from(form.querySelectorAll('input[name="additional-services"]:checked'))
      .map((input) => input.value);
  }

  function getItems() {
    return Array.from(form.querySelectorAll(".item-row input"))
      .map((input) => {
        const quantity = Number(input.value || 0);
        if (quantity <= 0) return null;
        const label = input.closest(".item-row").querySelector("span").textContent;
        return `${quantity} × ${label}`;
      })
      .filter(Boolean);
  }

  function escapeHtml(value) {
    const element = document.createElement("div");
    element.textContent = String(value);
    return element.innerHTML;
  }

  function summaryRow(label, value) {
    return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "Not provided")}</dd></div>`;
  }

  function summaryGroup(title, rows, full = false) {
    return `<article class="summary-group${full ? " full" : ""}">
      <h4>${escapeHtml(title)}</h4>
      <dl>${rows.join("")}</dl>
    </article>`;
  }

  function updateSummary() {
    const items = getItems();
    const services = getSelectedServices();
    const groups = [
      summaryGroup("Customer and move", [
        summaryRow("Name", valueOf("name")),
        summaryRow("Email", valueOf("email")),
        summaryRow("Telephone", valueOf("phone")),
        summaryRow("Preferred date", valueOf("moving-date")),
        summaryRow("Collection address", [valueOf("collection-address"), valueOf("collection-postcode")].filter(Boolean).join(", ")),
        summaryRow("Delivery address", [valueOf("delivery-address"), valueOf("delivery-postcode")].filter(Boolean).join(", "))
      ]),
      summaryGroup("Property and access", [
        summaryRow("Property type", valueOf("property-type")),
        summaryRow("Bedrooms", valueOf("bedrooms")),
        summaryRow("Approximate size", valueOf("property-size")),
        summaryRow("Parking and loading", valueOf("parking-access")),
        summaryRow("Collection access", `Floor ${valueOf("collection-floor") || "not stated"}; ${valueOf("collection-stairs") || "stairs not stated"}; ${valueOf("collection-lift") || "lift not stated"}`),
        summaryRow("Delivery access", `Floor ${valueOf("delivery-floor") || "not stated"}; ${valueOf("delivery-stairs") || "stairs not stated"}; ${valueOf("delivery-lift") || "lift not stated"}`)
      ]),
      summaryGroup("Inventory", [
        summaryRow("Furniture and household items", items.length ? items.join(", ") : "No standard items entered"),
        summaryRow("Other items", valueOf("other-items"))
      ], true),
      summaryGroup("Additional services", [
        summaryRow("Requested", services.length ? services.join(", ") : "None selected"),
        summaryRow("Other information", valueOf("additional-information"))
      ], true)
    ];

    document.getElementById("quote-summary").innerHTML = groups.join("");
  }

  function clearInvalidFields(stepElement) {
    stepElement.querySelectorAll(".invalid-field").forEach((field) => {
      field.classList.remove("invalid-field");
    });
  }

  function validateStep(stepNumber) {
    const stepElement = steps.find((step) => Number(step.dataset.step) === stepNumber);
    if (!stepElement) return false;
    clearInvalidFields(stepElement);

    const invalidFields = Array.from(stepElement.querySelectorAll("input, select, textarea"))
      .filter((field) => !field.disabled && !field.validity.valid);

    if (invalidFields.length) {
      invalidFields.forEach((field) => field.classList.add("invalid-field"));
      invalidFields[0].focus();
      invalidFields[0].scrollIntoView({ behavior: "smooth", block: "center" });
      status.textContent = `Please correct the highlighted fields in step ${stepNumber}.`;
      return false;
    }

    if (stepNumber === 3 && !getItems().length && !valueOf("other-items")) {
      itemsError.hidden = false;
      const otherItems = document.getElementById("other-items");
      otherItems.classList.add("invalid-field");
      otherItems.focus();
      status.textContent = "Please add at least one item or describe another item.";
      return false;
    }

    if (stepNumber === 3) itemsError.hidden = true;
    status.textContent = `Step ${stepNumber} of 5 complete`;
    return true;
  }

  function showStep(stepNumber) {
    currentStep = stepNumber;

    steps.forEach((step) => {
      step.classList.toggle("active", Number(step.dataset.step) === stepNumber);
    });

    progressItems.forEach((item) => {
      const itemStep = Number(item.dataset.progress);
      item.classList.toggle("active", itemStep === stepNumber);
      item.classList.toggle("complete", itemStep < stepNumber);
    });

    status.textContent = stepNumber === 5
      ? "Review your details, then send your quotation enquiry."
      : `Step ${stepNumber} of 5`;
    backButton.hidden = stepNumber === 1;
    nextButton.hidden = stepNumber === 5;

    if (stepNumber === 5) {
      updateSummary();
      form.querySelector('[data-step="5"]').scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      form.querySelector(".quote-progress").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function validateAllSteps() {
    for (let stepNumber = 1; stepNumber <= 4; stepNumber += 1) {
      const stepElement = steps.find((step) => Number(step.dataset.step) === stepNumber);
      const invalid = Array.from(stepElement.querySelectorAll("input, select, textarea"))
        .some((field) => !field.disabled && !field.validity.valid);
      const missingItems = stepNumber === 3 && !getItems().length && !valueOf("other-items");

      if (invalid || missingItems) {
        showStep(stepNumber);
        validateStep(stepNumber);
        return false;
      }
    }

    return true;
  }

  nextButton.addEventListener("click", function () {
    if (!validateStep(currentStep)) return;
    if (currentStep < 5) showStep(currentStep + 1);
  });

  backButton.addEventListener("click", function () {
    if (currentStep > 1) showStep(currentStep - 1);
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (currentStep !== 5) {
      if (validateStep(currentStep)) showStep(currentStep + 1);
      return;
    }

    if (submitting || !validateAllSteps()) return;

    submitting = true;
    submitButton.disabled = true;
    submitError.hidden = true;
    submitStatus.textContent = "Sending your quotation enquiry…";

    try {
      await window.CambridgeFormSubmit.submit(form);
      form.reset();
      form.hidden = true;
      submitSuccess.hidden = false;
      submitSuccess.focus();
    } catch {
      submitting = false;
      submitButton.disabled = false;
      submitStatus.textContent = "";
      submitError.hidden = false;
      submitError.focus();
    }
  });

  form.addEventListener("input", function (event) {
    if (event.target.classList.contains("invalid-field")) {
      event.target.classList.remove("invalid-field");
    }
  });

  const movingDate = form.elements.namedItem("moving-date");
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  movingDate.min = today.toISOString().slice(0, 10);

  showStep(1);
})();
