document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('menu-availability-admin');
  if (!panel || !window.RTKMenuCatalogue) return;
  const list = panel.querySelector('[data-menu-list]');
  const search = panel.querySelector('input[type="search"]');
  const status = panel.querySelector('[role="status"]');
  const refreshButton = panel.querySelector('[data-menu-refresh]');
  const categories = window.RTKMenuCatalogue.create().MENU_CATEGORIES;
  let unavailable = new Set(), loaded = false, busy = false;

  function render() {
    list.replaceChildren();
    if (!loaded) return;
    const term = search.value.trim().toLowerCase();
    for (const category of categories) {
      const items = category.items.filter(item =>
        (category.title + ' ' + item.name).toLowerCase().includes(term));
      if (!items.length) continue;
      const heading = document.createElement('h3');
      heading.textContent = category.title;
      list.append(heading);
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'menu-availability-row';
        const name = document.createElement('span');
        name.textContent = item.name;
        const button = document.createElement('button');
        const blocked = unavailable.has(item.id);
        button.type = 'button';
        button.className = 'btn';
        button.textContent = blocked ? 'Unavailable · Make available' : 'Available · Mark unavailable';
        button.setAttribute('aria-label', button.textContent + ': ' + item.name);
        button.disabled = busy;
        button.addEventListener('click', () => save(item, blocked));
        row.append(name, button);
        list.append(row);
      }
    }
  }

  async function readAvailability() {
    const response = await fetch('/api/menu-availability', {cache:'no-store', signal:AbortSignal.timeout(8000)});
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.unavailable)) throw Error('Availability unavailable');
    unavailable = new Set(data.unavailable);
    loaded = true;
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    refreshButton.disabled = true;
    status.textContent = 'Checking availability…';
    render();
    try {
      await readAvailability();
      status.textContent = unavailable.size + ' item(s) currently unavailable.';
    } catch {
      loaded = false;
      status.textContent = 'Could not check availability. Try refreshing.';
    } finally {
      busy = false;
      refreshButton.disabled = false;
      render();
    }
  }

  async function save(item, available) {
    if (busy || !loaded) return;
    busy = true;
    refreshButton.disabled = true;
    status.textContent = 'Saving ' + item.name + '…';
    render();
    try {
      const response = await fetch('/admin-api/amendments', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'set_menu_availability', itemId:item.id, available}),
        signal:AbortSignal.timeout(30000)
      });
      const data = await response.json();
      if (!response.ok || data.itemId !== item.id || data.available !== available)
        throw Error('Change not confirmed');
      await readAvailability();
      status.textContent = item.name + (unavailable.has(item.id) ? ' is unavailable.' : ' is available.');
    } catch {
      loaded = false;
      status.textContent = 'Could not confirm the update. Refresh to check the saved status.';
    } finally {
      busy = false;
      refreshButton.disabled = false;
      render();
    }
  }

  panel.addEventListener('toggle', () => { if (panel.open) refresh(); });
  refreshButton.addEventListener('click', refresh);
  search.addEventListener('input', render);
});
