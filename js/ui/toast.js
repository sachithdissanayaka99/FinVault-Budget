function showToast(msg) {
    const el = document.getElementById("toastBox");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

export { showToast };
