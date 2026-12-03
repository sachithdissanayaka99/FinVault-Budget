function openModal(title, html) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = html;
    document.getElementById("modalBackdrop").classList.add("open");
  }

function closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
  }

export { openModal, closeModal };
