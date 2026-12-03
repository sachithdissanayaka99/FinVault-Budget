function openDrawer() {
    document.getElementById("drawerBackdrop").classList.add("open");
  }

function closeDrawer() {
    document.getElementById("drawerBackdrop").classList.remove("open");
  }

export { openDrawer, closeDrawer };
