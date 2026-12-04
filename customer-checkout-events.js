(function(root){
'use strict';
function create(deps){
function bind(){
// safe listeners
if (deps.checkoutClose) {
  deps.checkoutClose.addEventListener('click', deps.closeCheckout);
}
if (deps.checkoutCancel) {
  deps.checkoutCancel.addEventListener('click', deps.closeCheckout);
}
if (deps.checkoutModal) {
  deps.checkoutModal.addEventListener('click', (e) => {
    if (e.target === deps.checkoutModal) deps.closeCheckout();
  });
}

let addressTimer;
const addressValue = () => deps.document.getElementById('cust-address')?.value?.trim() || '';
const isDelivery = () => deps.document.querySelector('input[name="order-type"]:checked')?.value === 'delivery';

function invalidateAvailability(message) {
  const generation = ++deps.checkoutAvailability.generation;
  deps.window.RTKBookingClient?.cancelAvailability?.();
  deps.checkoutAvailability.hints = null;
  deps.checkoutAvailability.unverifiedTimes = new Set();
  deps.checkoutAvailability.driverBusyTimes = new Set();
  deps.clearPreferredTimeSelect(message);
  return generation;
}

function invalidateAddress(status) {
  clearTimeout(addressTimer);
  deps.window.RTKDeliveryAddressRequest = (deps.window.RTKDeliveryAddressRequest || 0) + 1;
  deps.window.RTKDeliveryAddressStatus = status;
  deps.window.customerLat = undefined;
  deps.window.customerLng = undefined;
}

async function validateDeliveryAddress() {
  clearTimeout(addressTimer);
  const address = addressValue();
  if (!isDelivery() || !address || deps.window.RTKDeliveryAddressStatus === 'checking' ||
      deps.window.RTKDeliveryAddressStatus === 'verified') return;
  const request = deps.window.RTKDeliveryAddressRequest;
  deps.window.RTKDeliveryAddressStatus = 'checking';
  deps.updateCheckoutSubmitButton();
  await deps.refreshCheckoutPricingAndRender();
  if (!isDelivery() || address !== addressValue() || request !== deps.window.RTKDeliveryAddressRequest || deps.window.RTKDeliveryAddressStatus !== 'checking') return;
  const validation = deps.geocodeCustomerAddress(address);
  const validationRequest = deps.window.RTKDeliveryAddressRequest;
  await validation;
  if (!isDelivery() || address !== addressValue() || validationRequest !== deps.window.RTKDeliveryAddressRequest || deps.window.RTKDeliveryAddressStatus !== 'verified') return;
  const date = deps.document.getElementById('cust-preferred-date')?.value;
  await deps.populatePreferredTimeSelect(date);
}

deps.document.addEventListener('change', async (event) => {
  if (!event.target?.matches('input[name="order-type"]')) return;
  const delivery = isDelivery();
  invalidateAddress(delivery && addressValue() ? 'pending' : 'empty');
  deps.updateAddressRequirement();
  deps.updateCheckoutSubmitButton();
  deps.updateCheckoutOrderSummary();
  const generation = invalidateAvailability(delivery && !addressValue() ?
    'Enter your delivery address first' : 'Checking times for your order type…');
  const date = deps.document.getElementById('cust-preferred-date')?.value;
  const context = deps.availabilityContextKey(date);
  await deps.refreshCheckoutPricingAndRender();
  if (generation !== deps.checkoutAvailability.generation || context !== deps.availabilityContextKey(date)) return;
  if (delivery) {
    if (addressValue()) await validateDeliveryAddress();
  } else {
    await deps.populatePreferredTimeSelect(date);
  }
});

deps.document.addEventListener('DOMContentLoaded', () => {
  deps.document.getElementById('cust-address')?.addEventListener('blur', validateDeliveryAddress);
});

deps.document.addEventListener('input', (event) => {
  if (event.target?.id !== 'cust-address') return;
  deps.updateCheckoutOrderSummary();
  const address = addressValue();
  invalidateAddress(address ? 'pending' : 'empty');
  if (!isDelivery()) return;
  invalidateAvailability(address ? 'Finish entering your delivery address' : 'Enter your delivery address first');
  deps.updateCheckoutSubmitButton();
  void deps.refreshCheckoutPricingAndRender();
  if (address.length > 5) addressTimer = setTimeout(validateDeliveryAddress, 900);
});

// Open checkout (safe)
if (deps.openCheckoutBtn) {
  deps.openCheckoutBtn.addEventListener('click', () => {
    if (!deps.window.basket || deps.window.basket.length === 0) {
      if (deps.orderMsg) {
        deps.orderMsg.textContent = 'Your basket is empty.';
        deps.orderMsg.style.color = '#b02a2a';
      }
      return;
    }

    if (deps.orderMsg) {
      deps.orderMsg.textContent = '';
      deps.orderMsg.style.color = '';
    }
    const subtotal = deps.window.basket.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    deps.openCheckout(subtotal);
  });
}



}
return {bind};
}
function createPricingBindings(deps){
function bindPreferredTimeDiscount(){
deps.document
  .getElementById("cust-preferred-time")
  ?.addEventListener("change", async () => {
    await deps.refreshAppliedDiscountCode();
  });
}
function bindTotalRecompute(){
(function wireCheckoutTotalRecompute() {
  const timeEl =
    deps.document.getElementById('preferred-time') ||
    deps.document.querySelector('input[name="preferred_time"]');

  const asapEl =
    deps.document.getElementById('asap') ||
    deps.document.getElementById('asap-requested') ||
    deps.document.getElementById('asapRequested') ||
    deps.document.querySelector('input[name="asap_requested"]');

  if (timeEl) {
    timeEl.addEventListener('input', deps.recomputeCheckoutTotals);
    timeEl.addEventListener('change', deps.recomputeCheckoutTotals);
  }

  if (asapEl) {
    asapEl.addEventListener('change', deps.recomputeCheckoutTotals);
  }

  if (typeof deps.orderTypeRadios !== 'undefined' && deps.orderTypeRadios?.length) {
    deps.orderTypeRadios.forEach(r => r.addEventListener('change', deps.recomputeCheckoutTotals));
  }
})();
}
function bindOrderTypeTotals(){
deps.orderTypeRadios.forEach(r => r.addEventListener('change', deps.recomputeCheckoutTotals));
}
function bindDiscountCode(){
deps.document.getElementById("apply-discount-code-btn")?.addEventListener("click", async () => {

  const input = deps.document.getElementById("discount-code-input");
  const message = deps.document.getElementById("discount-code-message");

  const foodSubtotal = Number(deps.checkoutBaseSubtotal || 0);

  const result = await deps.validateDiscountCode(
    input.value,
    foodSubtotal
  );

  if (!result.valid) {

    deps.appliedDiscountCode = null;
    deps.appliedDiscountAmount = 0;

    if (message) {
      message.textContent = result.reason;
      message.className = "discount-code-message error";
    }

    deps.recomputeCheckoutTotals();
    return;

	  deps.appliedDiscountAmount =
    result.discountAmount;

  // 👇 ADD THIS
  deps.recomputeCheckoutTotals();
  }

  deps.appliedDiscountCode = result.code;
  deps.appliedDiscountAmount = result.discountAmount;

  if (message) {
    message.textContent =
      `${result.code} applied: £${result.discountAmount.toFixed(2)} off`;

    message.className =
      "discount-code-message success";
  }

  deps.recomputeCheckoutTotals();

});
}
return {bindPreferredTimeDiscount,bindTotalRecompute,bindOrderTypeTotals,bindDiscountCode};
}
if(typeof module==='object'&&module.exports)module.exports={create,createPricingBindings};
if(root)root.RTKCheckoutEvents={create,createPricingBindings};
})(typeof window!=='undefined'?window:null);
