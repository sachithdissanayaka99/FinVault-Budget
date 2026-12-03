function goTab(tabName) {
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(b => b.classList.remove("active"));
    document.getElementById(`view-${tabName}`).classList.add("active");
    document.querySelector(`.nav-item[data-tab="${tabName}"]`).classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

export { goTab };
