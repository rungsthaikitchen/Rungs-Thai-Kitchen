(function(root){
'use strict';
function create({fetch,document,location}) {
  const rehearsal = location?.hostname.endsWith('.rungsthaikitchen.pages.dev') &&
    new URLSearchParams(location.search).get('ask-chef-stock') === 'rehearsal';
  const endpoint = rehearsal ? '/api/menu-availability?ask-chef-stock=rehearsal' : '/api/menu-availability';
  let unavailable = new Set();
  let known = false;
  let pending = null;

  function render() {
    for (const card of document.querySelectorAll('#menu-list .menu-item-card')) {
      const blocked = unavailable.has(card.dataset.id);
      card.classList.toggle('menu-item-unavailable', blocked);
      const button = card.querySelector('button[data-id]');
      if (button) {
        if (blocked && button.textContent !== 'Currently unavailable') {
          button.dataset.availableLabel = button.textContent;
          button.dataset.availableAria = button.getAttribute('aria-label') || button.textContent;
        }
        button.disabled = blocked;
        if (blocked) {
          button.textContent = 'Currently unavailable';
          button.setAttribute('aria-label', 'Currently unavailable');
        } else if (button.dataset.availableLabel) {
          button.textContent = button.dataset.availableLabel;
          button.setAttribute('aria-label', button.dataset.availableAria);
          delete button.dataset.availableLabel;
          delete button.dataset.availableAria;
        }
      }
      card.dispatchEvent(new Event('rtk-menu-availability'));
    }
  }

  function refresh() {
    if (pending) return pending;
    pending = (async () => {
      const response = await fetch(endpoint, {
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
if (root) root.RTKMenuAvailability = create({fetch:root.fetch.bind(root), document:root.document, location:root.location});
})(typeof window !== 'undefined' ? window : null);
