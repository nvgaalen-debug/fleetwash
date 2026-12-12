// Nep van nodemailer: geen echte SMTP-verbinding, alleen in het geheugen bijhouden wat verstuurd
// zou worden (en, voor foutscenario's, een ingestelde fout teruggeven).
const STATE = (globalThis.__WASROUTE_SMTP ||= { calls: [], throwNext: null });

function createTransport(opts) {
  return {
    async sendMail(msg) {
      STATE.calls.push({ opts, msg });
      if (STATE.throwNext) { const e = STATE.throwNext; STATE.throwNext = null; throw e; }
      return { messageId: "test-" + STATE.calls.length };
    },
  };
}

export function resetSmtp() { STATE.calls = []; STATE.throwNext = null; }
export function smtpCalls() { return STATE.calls; }
export function smtpThrowNext(err) { STATE.throwNext = err; }

export default { createTransport };
