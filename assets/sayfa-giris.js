/**
 * İlan AI — giriş / üye ol (giris.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["giris"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 */
(function () {
  "use strict";
  const { D, A, $, $$, esc, normPhone } = EMLAK.app;

  // ── Giriş / Üye ol ──────────────────────────────────────────────────────
  function pageGiris() {
    const next = new URLSearchParams(location.search).get("next");
    const goNext = () => { location.href = /^[a-z-]+\.html$/.test(next || "") ? next : "hesap.html"; };
    if (!D.hasServer()) {
      $("#authStatic").style.display = "";
      $("#loginForm").style.display = "none";
      $("#registerForm").style.display = "none";
      $("#authTabs").style.display = "none";
      return;
    }
    if (A.user()) { goNext(); return; }
    if (new URLSearchParams(location.search).get("kayit") === "1") selectTab("register");

    function selectTab(name) {
      $$("#authTabs .tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      $("#loginForm").style.display = name === "login" ? "" : "none";
      $("#registerForm").style.display = name === "register" ? "" : "none";
    }
    $$("#authTabs .tab-btn").forEach((b) => b.addEventListener("click", () => selectTab(b.dataset.tab)));

    async function run(btn, outEl, fn) {
      const out = $(outEl), b = $(btn);
      const label = b.textContent;
      b.disabled = true; b.textContent = "Lütfen bekleyin…";
      try {
        const r = await fn();
        if (r && r.token) { goNext(); return; }
        out.innerHTML = `<span style="color:var(--over)">${esc((r && r.error) || "İşlem tamamlanamadı.")}</span>`;
      } catch (e) {
        out.innerHTML = '<span style="color:var(--over)">Sunucuya ulaşılamadı, lütfen tekrar deneyin.</span>';
      }
      b.disabled = false; b.textContent = label;
    }

    $("#loginSubmit").addEventListener("click", () => {
      const email = $("#lEmail").value.trim(), pass = $("#lPass").value;
      if (!email || !pass) {
        $("#loginOut").innerHTML = '<span style="color:var(--over)">E-posta ve şifrenizi girin.</span>';
        return;
      }
      run("#loginSubmit", "#loginOut", () => A.login(email, pass));
    });
    $("#lPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#loginSubmit").click(); });

    $("#registerSubmit").addEventListener("click", () => {
      const payload = {
        name: $("#rName").value.trim(), email: $("#rEmail").value.trim(),
        phone: $("#rPhone").value.trim(), password: $("#rPass").value,
        userType: $("#rType").value, launchNotify: $("#rNotify").checked,
      };
      const out = $("#registerOut");
      if (!payload.name || !payload.email || !payload.phone || !payload.password) {
        out.innerHTML = '<span style="color:var(--over)">Tüm alanları doldurun.</span>'; return;
      }
      if (payload.password.length < 8) {
        out.innerHTML = '<span style="color:var(--over)">Şifre en az 8 karakter olmalı.</span>'; return;
      }
      if (!normPhone(payload.phone)) {
        out.innerHTML = '<span style="color:var(--over)">Telefon numarası geçersiz (örn. 05XX XXX XX XX).</span>'; return;
      }
      if (!$("#rTerms").checked) {
        out.innerHTML = '<span style="color:var(--over)">Devam etmek için Kullanım Koşulları ve KVKK Aydınlatma Metni onayını işaretleyin.</span>'; return;
      }
      payload.consent = true;
      run("#registerSubmit", "#registerOut", () => A.register(payload));
    });
    $("#rPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#registerSubmit").click(); });
  }

  EMLAK.app.pages["giris"] = pageGiris;
})();
