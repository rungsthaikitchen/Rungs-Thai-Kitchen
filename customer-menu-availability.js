(function(root){
'use strict';
function create({fetch,document}) {
  let unavailable = new Set();
  let known = false;
  let pending = null;

  function render() {
    for (const card of document.querySelectorAll('#menu-list .menu-item-card')) {
      const blocked = unavailable.has(card.dataset.id);
      card.classList.toggle('menu-item-unavailable', blocked);
      const button = card.querySelector('button[data-id]');
      if (button) {
        if (!button.dataset.availableLabel) button.dataset.availableLabel = button.textContent;
        button.disabled = blocked;
        button.textContent = blocked ? 'Currently unavailable' : button.dataset.availableLabel;
        button.setAttribute('aria-label', button.textContent);
      }
      card.dispatchEvent(new Event('rtk-menu-availability'));
    }
  }

  function refresh() {
    if (pending) return pending;
    pending = (async () => {
      const response = await fetch('/api/menu-availability', {
        cache:'no-store', signal:AbortSignal.timeout(8000)
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.unavailable) ||
          data.unavailable.some(id => typeof id !== 'string')) {
        throw Error('Menu availability could not be checked');
      }
      unavailable = new Set(data.unavailable);
      known = true;
      render();
      return unavailable;
    })().catch(error => {
      known = false;
      throw error;
    }).finally(() => { pending = null; });
    return pending;
  }

  function blockedItems(items) {
    return items.filter(item => unavailable.has(item.itemId));
  }

  return {refresh, render, blockedItems,
    canCustomise: id => known && !unavailable.has(id)};
}

if (typeof module === 'object' && module.exports) module.exports = {create};
if (root) root.RTKMenuAvailability = create({fetch:root.fetch.bind(root), document:root.document});
})(typeof window !== 'undefined' ? window : null);
