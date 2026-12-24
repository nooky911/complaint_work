const invalidFields = [
  ':is(input, textarea, select, [role="button"])[aria-invalid="true"]:not(:disabled):not([aria-disabled="true"]):not(.ant-input)',
  '[data-field-invalid="true"]',
  '.ant-form-item-has-error .ant-input-affix-wrapper',
].join(", ");

const fieldAnimations = new WeakMap();

export function shakeInvalidFields(scope) {
  if (!scope || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // React должен успеть выставить подсветку после текущей проверки формы.
  window.requestAnimationFrame(() => {
    for (const field of scope.querySelectorAll(invalidFields)) {
      if (!field.getClientRects().length) continue;
      if (field.parentElement.closest('[data-field-invalid="true"]')) continue;
      fieldAnimations.get(field)?.cancel();
      fieldAnimations.set(field, field.animate(
        [0, -3, 3, -3, 3, 0].map((offset) => ({ translate: `${offset}px` })),
        { duration: 240, easing: "ease-out" },
      ));
    }
  });
}
