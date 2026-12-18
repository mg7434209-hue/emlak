/**
 * İlan AI — yeni şifre belirle (sifre-sifirla.html)
 * app.js (çekirdek) dosyasından SONRA yüklenir; ortak yardımcılara yalnız EMLAK.app üzerinden erişir
 * ve kendini EMLAK.app.pages["sifre"] olarak kaydeder (yönlendirici <body data-page> ile çağırır).
 *
 * Tek kullanımlık jeton, e-postadaki bağlantının PARÇA kısmındadır (sifre-sifirla.html#t=…): sunucu
 * günlüklerine ve Referer başlığına düşmez. Sayfa jetonu okur, adres çubuğundan hemen siler ve yalnız
 * POST /api/auth/reset gövdesinde gönderir; cihazda SAKLAMAZ.
 */
(function () {
  "use strict";
  const { C, D, A, $, esc } = EMLAK.app;

  function pageSifre() {
    const m = /(?:^#|&)t=([A-Za-z0-9_-]{40,64})(?:&|$)/.exec(location.hash || "");
    const token = m ? m[1] : "";
    if (location.hash) { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* adres değiştirilemedi */ } }
    if (!token || !D.hasServer()) return;       // bağlantısız açılış: sayfadaki açıklama görünür kalır

    $("#resetMissing").style.display = "none";
    $("#resetForm").style.display = "";
    const out = $("#resetOut");
    const say = (text, bad) => { out.hidden = false; out.innerHTML = bad ? `<span style="color:var(--over)">${esc(text)}</span>` : esc(text); };
    const mins = (C.mail || {}).resetMinutes;
    if (mins) say("Bağlantı " + mins + " dakika geçerlidir ve yalnızca bir kez kullanılabilir.");

    $("#resetSubmit").addEventListener("click", async () => {
      const p1 = $("#nPass1").value, p2 = $("#nPass2").value;
      if (p1.length < 8) { say("Şifre en az 8 karakter olmalı.", true); return; }
      if (p1 !== p2) { say("Şifreler aynı değil.", true); return; }
      const btn = $("#resetSubmit");
      btn.disabled = true;
      let r = null;
      try { r = await A.resetPassword(token, p1); } catch (e) { r = { error: "Sunucuya ulaşılamadı, lütfen tekrar deneyin." }; }
      btn.disabled = false;
      if (r && r.ok) {
        A.logout();                                // bu cihazdaki eski oturum da sunucuda geçersiz oldu
        $("#resetForm").style.display = "none";
        $("#resetDone").style.display = "";
        $("#resetDoneText").innerHTML = `<b style="color:var(--verified)">${EMLAK.icon("check")} Şifreniz değiştirildi.</b> Yeni şifrenizle giriş yapabilirsiniz. Diğer cihazlardaki açık oturumlarınız kapatıldı.`;
        return;
      }
      say((r && r.error) || "İşlem tamamlanamadı.", true);
      if (r && r.invalid) {                        // jeton geçersiz/süresi dolmuş: form kapanır, yeni bağlantı istenir
        $("#resetForm").style.display = "none";
        const miss = $("#resetMissing");
        miss.style.display = "";
        miss.innerHTML = `<span style="color:var(--over)">${esc(r.error)}</span> <a href="giris.html#sifremi-unuttum">Yeni bağlantı iste</a>`;
      }
    });
    $("#nPass2").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#resetSubmit").click(); });
  }

  EMLAK.app.pages["sifre"] = pageSifre;
})();
