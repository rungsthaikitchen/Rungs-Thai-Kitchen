(function(root){
'use strict';
function create(context){
const {document,window,alert}=context;
let menuOpener;

function openMenuOverlay(trigger = document.activeElement) {
	  if (!context.menuOverlay || context.menuOverlay.classList.contains('show')) return;
	  menuOpener = trigger;
	  context.menuOverlay.classList.add('show');
	  context.menuOverlay.setAttribute('aria-hidden', 'false');
	  document.body.style.overflow = 'hidden';   // stop background scroll
	  document.body.classList.add('menu-open');  // 👈 NEW: flag that menu is open
	  context.menuClose?.focus();
	}


function closeMenuOverlay() {
	  if (!context.menuOverlay) return;
	  context.menuOverlay.classList.remove('show');
	  document.body.style.overflow = '';
	  document.body.classList.remove('menu-open'); // 👈 NEW: remove flag
	  menuOpener?.focus();
	  menuOpener = null;
	  context.menuOverlay.setAttribute('aria-hidden', 'true');
	}


function bindEarly(){
// Header nav "Menu" link
if (context.menuLink) {
  context.menuLink.addEventListener('click', (e) => {
    e.preventDefault();
    openMenuOverlay(e.currentTarget);
  });
}

// Floating FAB "Menu" button
if (context.menuFab) {
  context.menuFab.addEventListener('click', (e) => {
    e.preventDefault();
    openMenuOverlay(e.currentTarget);
  });
}

if (context.menuFab) {
  const syncFloatingMenu = () => {
    const nav = context.menuLink?.closest?.('nav') || context.menuLink;
    const bounds = nav?.getBoundingClientRect?.();
    const show = bounds ? window.scrollY > 0 && bounds.bottom <= 0 : window.scrollY > 300;
    if (show) context.menuFab.classList.remove('hidden');
    else context.menuFab.classList.add('hidden');
  };
  // Start hidden, then reflect restored scroll position and actual navigation visibility.
  syncFloatingMenu();
  for (const event of ['scroll', 'resize', 'orientationchange', 'load', 'pageshow']) {
    window.addEventListener(event, syncFloatingMenu, {passive:true});
  }
}

// Close X in overlay
if (context.menuClose) {
  context.menuClose.addEventListener('click', closeMenuOverlay);
}

// Click outside sheet closes
if (context.menuOverlay) {
  context.menuOverlay.addEventListener('click', (e) => {
    if (e.target === context.menuOverlay) closeMenuOverlay();
  });
}

// Proceed to checkout button in overlay
if (context.menuCheckoutBtn) {
  context.menuCheckoutBtn.addEventListener('click', () => {
    if (!context.basket || context.basket.length === 0) {
      alert('Please add at least one dish before proceeding to checkout.');
      return;
    }

    // close the menu overlay
    closeMenuOverlay();

    // compute subtotal from basket and open checkout
    const subtotal = context.basket.reduce(
      (sum, line) => sum + line.unitPrice * line.qty,
      0
    );
    (0, context.openCheckout)(subtotal);
  });
}

// ESC key closes popup too
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.defaultPrevented && !e.repeat && document.getElementById?.('modal')?.style.display !== 'flex' && context.menuOverlay?.classList.contains('show')) {
    closeMenuOverlay();
  }
});
}

function bindLate(){
  // Homepage order shortcut uses the same overlay and focus restoration.
  document.getElementById?.('hero-order-now')?.addEventListener('click', event => {
    openMenuOverlay(event.currentTarget);
  });
	  if (context.menuLink) {
		context.menuLink.addEventListener('click', (e) => {
		  e.preventDefault();
		  openMenuOverlay(e.currentTarget);
		});
	  }

	  if (context.menuClose) {
		context.menuClose.addEventListener('click', () => {
		  closeMenuOverlay();
		});
	  }

	  if (context.menuOverlay) {
		// click outside the inner card closes
		context.menuOverlay.addEventListener('click', (e) => {
		  if (e.target === context.menuOverlay) closeMenuOverlay();
		});
	  }

	  // ESC key closes popup too
	  document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && !e.defaultPrevented && !e.repeat && document.getElementById?.('modal')?.style.display !== 'flex' && context.menuOverlay?.classList.contains('show')) {
		  closeMenuOverlay();
		}
	  });

}
return {openMenuOverlay,closeMenuOverlay,bindEarly,bindLate};
}
if(typeof module==='object'&&module.exports)module.exports={create};
if(root)root.RTKMenuOverlay={create};
})(typeof window!=='undefined'?window:null);
