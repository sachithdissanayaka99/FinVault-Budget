const templateCache = new Map();

export async function loadViewTemplate(viewName) {
  if (templateCache.has(viewName)) {
    return templateCache.get(viewName);
  }

  const res = await fetch(`views/${viewName}.html?_t=${Date.now()}`);
  if (!res.ok) {
    throw new Error(`Unable to load view template: views/${viewName}.html (${res.status})`);
  }

  const html = await res.text();
  templateCache.set(viewName, html);
  return html;
}

export async function renderViewIntoRoot(viewName) {
  const root = document.getElementById('appRoot');
  if (!root) {
    throw new Error('Missing #appRoot container in index.html.');
  }

  const html = await loadViewTemplate(viewName);
  root.innerHTML = html;

  // Highlight active navigation items across topbar/drawer
  document.querySelectorAll('[data-view], [data-nav-view]').forEach((el) => {
    const target = el.dataset.view || el.dataset.navView;
    el.classList.toggle('active', target === viewName);
  });

  return root;
}

export function clearViewCache() {
  templateCache.clear();
}
