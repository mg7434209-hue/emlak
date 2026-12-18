/**
 * İlan AI — testler için sahte SMTP sunucusu (yalnız 127.0.0.1; hiçbir gerçek sunucuya bağlanmaz).
 * tests/mail.test.js ve tests/ui.test.js kullanır. Yayın izin listesinde değildir (tests/ → 404).
 *
 *   const smtp = await start({ tls: {key, cert}?, implicit?, noStartTls?, failData?, authFail? });
 *   smtp.port · smtp.messages [{from, to, raw, headers, subject, text, html}] · smtp.sawPlainAuth
 *   await smtp.waitFor(n, ms) · smtp.close()
 */
"use strict";
const net = require("net");
const tls = require("tls");

/** Ham iletiyi çözer: başlıklar (katlanmış satırlar birleştirilir), RFC 2047 konu, base64 text/plain + text/html. */
function parse(raw) {
  const cut = raw.indexOf("\r\n\r\n");
  const headText = raw.slice(0, cut), body = raw.slice(cut + 4);
  const headerLines = headText.split("\r\n");
  const headers = {};
  headText.replace(/\r\n[ \t]+/g, " ").split("\r\n").forEach((l) => { const i = l.indexOf(":"); if (i > 0) headers[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); });
  const decodeWords = (v) => String(v || "").replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=\s*/gi, (m, b) => Buffer.from(b, "base64").toString("utf8"));
  const out = { headers, headerLines, headerNames: headerLines.filter((l) => /^[^\s:]+:/.test(l)).map((l) => l.slice(0, l.indexOf(":")).toLowerCase()), subject: decodeWords(headers.subject), text: "", html: "" };
  const bm = /boundary="([^"]+)"/.exec(headers["content-type"] || "");
  if (bm) {
    body.split("--" + bm[1]).forEach((part) => {
      const c = part.indexOf("\r\n\r\n");
      if (c < 0) return;
      const ph = part.slice(0, c).toLowerCase(), pb = Buffer.from(part.slice(c + 4).replace(/\s+/g, ""), "base64").toString("utf8");
      if (ph.indexOf("text/plain") >= 0) out.text = pb; else if (ph.indexOf("text/html") >= 0) out.html = pb;
    });
  }
  return out;
}

function start(opts) {
  opts = opts || {};
  const state = { messages: [], sawPlainAuth: false, connections: 0, dataAttempts: 0, port: 0 };
  let failData = opts.failData || 0;

  function session(sock, secure, upgraded) {
    let buf = "", mode = "cmd", from = "", to = [], data = "", authStep = 0;
    const say = (l) => { try { sock.write(l + "\r\n"); } catch (e) { /* kapandı */ } };
    const ehlo = () => {
      const caps = ["250-fake.test"];
      if (!secure && opts.tls && !opts.implicit && !opts.noStartTls) caps.push("250-STARTTLS");
      if (!opts.noAuth) caps.push("250-AUTH " + (opts.loginOnly ? "LOGIN" : "PLAIN LOGIN"));
      caps.push("250 OK");
      say(caps.join("\r\n"));
    };
    const authDone = () => { if (!secure) state.sawPlainAuth = true; say(opts.authFail ? "535 5.7.8 Kimlik reddedildi" : "235 2.7.0 OK"); };
    sock.setEncoding("utf8");
    sock.on("error", () => {});
    sock.on("data", (d) => {
      buf += d;
      for (;;) {
        if (mode === "data") {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buf.slice(0, end + 2).replace(/^\.\./gm, "."); buf = buf.slice(end + 5); mode = "cmd";
          state.dataAttempts++;
          if (failData > 0) { failData--; say("451 4.3.0 Gecici hata, sonra deneyin"); continue; }
          state.messages.push(Object.assign({ from, to: to.slice(), raw: data, secure }, parse(data)));
          say("250 2.0.0 Kabul edildi");
          continue;
        }
        const i = buf.indexOf("\r\n");
        if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (authStep === 1) { authStep = 2; say("334 UGFzc3dvcmQ6"); continue; }
        if (authStep === 2) { authStep = 0; authDone(); continue; }
        const up = line.toUpperCase();
        if (up.startsWith("EHLO")) ehlo();
        else if (up === "STARTTLS" && opts.tls && !secure && !opts.noStartTls) {
          say("220 2.0.0 TLS baslatin");
          sock.removeAllListeners("data");
          const sec = new tls.TLSSocket(sock, { isServer: true, key: opts.tls.key, cert: opts.tls.cert });
          session(sec, true, true);          // gerçek sunucular gibi: TLS sonrası yeniden karşılama YOK
          return;
        }
        else if (up.startsWith("AUTH PLAIN")) authDone();
        else if (up === "AUTH LOGIN") { authStep = 1; say("334 VXNlcm5hbWU6"); }
        else if (up.startsWith("MAIL FROM:")) { from = line.slice(10).replace(/[<>]/g, "").trim(); to = []; say("250 2.1.0 OK"); }
        else if (up.startsWith("RCPT TO:")) {
          const a = line.slice(8).replace(/[<>]/g, "").trim();
          if (opts.rejectRcpt && a.indexOf(opts.rejectRcpt) >= 0) say("550 5.1.1 <" + a + "> adres bulunamadi"); else { to.push(a); say("250 2.1.5 OK"); }
        }
        else if (up === "DATA") { mode = "data"; say("354 Devam"); }
        else if (up === "QUIT") { say("221 2.0.0 Hosca kal"); sock.end(); return; }
        else say("500 5.5.1 Bilinmeyen komut");
      }
    });
    if (!upgraded) say("220 fake.test ESMTP");
  }

  return new Promise((resolve, reject) => {
    const socks = new Set();
    const onConn = (secure) => (sock) => { state.connections++; socks.add(sock); sock.on("close", () => socks.delete(sock)); session(sock, secure); };
    const server = opts.implicit ? tls.createServer({ key: opts.tls.key, cert: opts.tls.cert }, onConn(true)) : net.createServer(onConn(false));
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      state.port = server.address().port;
      state.close = () => new Promise((r) => { server.close(() => r()); socks.forEach((s) => { try { s.destroy(); } catch (e) { /* kapalı */ } }); });
      state.waitFor = async (n, ms) => {
        const until = Date.now() + (ms || 5000);
        while (state.messages.length < n && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
        return state.messages.length >= n;
      };
      // "Bu sürede hiç yeni ileti gelmedi" doğrulaması için kısa bekleme
      state.settle = (ms) => new Promise((r) => setTimeout(r, ms || 400));
      resolve(state);
    });
  });
}

module.exports = { start, parse };
