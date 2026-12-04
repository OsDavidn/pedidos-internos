const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const PORT = process.env.PORT || 8765;
const SESSION_DIR = path.join(__dirname, '.wa_session');

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(__dirname));

let sock = null;
let waState = {
  status: 'connecting', // 'connecting' | 'qr' | 'connected' | 'disconnected'
  qrDataUrl: null,
  user: null,
  error: null
};

let reconnectTimer = null;

async function startWhatsApp() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    waState.status = 'connecting';
    waState.error = null;

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Pedidos Internos', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          waState.qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
          waState.status = 'qr';
          waState.user = null;
        } catch (err) {
          waState.error = err.message;
        }
      }

      if (connection === 'open') {
        waState.status = 'connected';
        waState.qrDataUrl = null;
        waState.error = null;
        waState.user = sock.user
          ? { id: sock.user.id, name: sock.user.name || sock.user.id.split(':')[0] }
          : null;
        console.log('WhatsApp conectado:', waState.user);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

        waState.status = 'disconnected';
        waState.user = null;

        if (loggedOut) {
          console.log('Sesión cerrada en WhatsApp. Limpiando credenciales...');
          fs.rmSync(SESSION_DIR, { recursive: true, force: true });
          reconnectTimer = setTimeout(startWhatsApp, 1000);
        } else {
          reconnectTimer = setTimeout(startWhatsApp, 3000);
        }
      }
    });
  } catch (err) {
    waState.status = 'disconnected';
    waState.error = err.message;
    reconnectTimer = setTimeout(startWhatsApp, 5000);
  }
}

app.get('/api/whatsapp/status', (req, res) => {
  res.json(waState);
});

app.post('/api/whatsapp/logout', async (req, res) => {
  try {
    if (sock) {
      await sock.logout().catch(() => {});
    }
    fs.rmSync(SESSION_DIR, { recursive: true, force: true });
    waState = { status: 'connecting', qrDataUrl: null, user: null, error: null };
    setTimeout(startWhatsApp, 500);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/whatsapp/send', async (req, res) => {
  try {
    if (!sock || waState.status !== 'connected') {
      return res.status(400).json({
        ok: false,
        error: 'WhatsApp no está conectado. Escanea el código QR primero.'
      });
    }

    const { phone, imageBase64, caption } = req.body || {};
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits || digits.length < 8) {
      return res.status(400).json({ ok: false, error: 'Número celular inválido.' });
    }
    if (!imageBase64) {
      return res.status(400).json({ ok: false, error: 'Falta la imagen del comprobante.' });
    }

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const imgBuffer = Buffer.from(base64Data, 'base64');

    let targetJid = `${digits}@s.whatsapp.net`;
    try {
      const [check] = await sock.onWhatsApp(digits);
      if (check && check.exists && check.jid) {
        targetJid = check.jid;
      } else if (check && check.exists === false) {
        return res.status(404).json({
          ok: false,
          error: `El número +${digits} no tiene cuenta de WhatsApp registrada.`
        });
      }
    } catch {
      // Continuar con JID estándar si onWhatsApp falla
    }

    await sock.sendMessage(targetJid, {
      image: imgBuffer,
      caption: caption || ''
    });

    res.json({ ok: true, jid: targetJid });
  } catch (err) {
    console.error('Error enviando WhatsApp:', err);
    res.status(500).json({ ok: false, error: err.message || 'Error al enviar mensaje' });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Pedidos Internos corriendo en http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  Object.values(nets).flat().forEach((net) => {
    if (net && net.family === 'IPv4' && !net.internal) {
      console.log(`Acceso en red local (otros equipos/celulares): http://${net.address}:${PORT}`);
    }
  });
  startWhatsApp();
});
