(function () {
  "use strict";

  // Fetch all the forms we want to apply custom Bootstrap validation styles to
  var forms = document.querySelectorAll(".needs-validation");

  // Loop over them and prevent submission
  Array.prototype.slice.call(forms).forEach(function (form) {
    form.addEventListener(
      "submit",
      function (event) {
        if (!form.checkValidity()) {
          event.preventDefault();
          event.stopPropagation();
        }

        form.classList.add("was-validated");
      },
      false,
    );
  });
})();

(function () {
  var token = document.querySelector("meta[name='csrf-token']")?.content;
  if (!token) return;
  document.querySelectorAll("form[method='POST'], form[method='post']").forEach(function (form) {
    if (form.querySelector("input[name='_csrf']")) return;
    var input = document.createElement("input");
    input.type = "hidden"; input.name = "_csrf"; input.value = token;
    form.appendChild(input);
  });
})();

(function () {
  "use strict";

  var bookingForm = document.querySelector(".booking-form");
  if (!bookingForm) return;

  var checkIn = bookingForm.querySelector("[name='booking[checkIn]']");
  var checkOut = bookingForm.querySelector("[name='booking[checkOut]']");
  var feedback = bookingForm.querySelector("[data-booking-feedback]");
  var reserveButton = bookingForm.querySelector("[data-reserve-button]");

  function validateDates() {
    checkOut.min = checkIn.value;
    if (checkIn.value && checkOut.value && checkOut.value <= checkIn.value) {
      checkOut.setCustomValidity("Check-out must be after check-in.");
    } else {
      checkOut.setCustomValidity("");
    }
  }

  function showFeedback(message) {
    feedback.textContent = message;
    feedback.classList.remove("d-none");
  }

  checkIn.addEventListener("change", validateDates);
  checkOut.addEventListener("change", validateDates);

  bookingForm.addEventListener("submit", async function (event) {
    validateDates();
    if (!bookingForm.checkValidity() || bookingForm.dataset.submitting === "true") return;

    event.preventDefault();
    bookingForm.dataset.submitting = "true";
    reserveButton.disabled = true;
    reserveButton.textContent = "Reserving...";
    feedback.classList.add("d-none");

    try {
      var response = await fetch(bookingForm.action, {
        method: "POST",
        body: new URLSearchParams(new FormData(bookingForm)),
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        credentials: "same-origin",
      });

      if (response.redirected) {
        window.location.assign(response.url);
        return;
      }
      if (response.status === 409) {
        showFeedback("Those dates are no longer available. Please choose different dates.");
      } else if (response.status === 400) {
        showFeedback("Please check your dates and guest count, then try again.");
      } else {
        showFeedback("We could not create your reservation. Please try again.");
      }
    } catch {
      showFeedback("We could not create your reservation. Please check your connection and try again.");
    } finally {
      bookingForm.dataset.submitting = "false";
      reserveButton.disabled = false;
      reserveButton.textContent = "Reserve";
    }
  });
})();
