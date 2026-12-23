const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const PORT = process.env.PORT || 8765;
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || '1992';
const AUTH_SECRET = process.env.AUTH_SECRET || 'pedidos-internos-secret-key-2026';
const SESSION_DIR = path.join(__dirname, '.wa_session');

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url');
  return sig === expected;
}

function requireAuth(req, res, next) {
  const token = req.headers['x-auth-token'];
  if (!verifyToken(token)) {
    return res.status(401).json({ ok: false, error: 'No autorizado. Inicia sesión.' });
  }
  next();
}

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
    let waSocketOpts = {
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Pedidos Internos', 'Chrome', '1.0.0']
    };
    try {
      const { version } = await fetchLatestBaileysVersion();
      waSocketOpts.version = version;
    } catch (verErr) {
      console.warn('No se pudo consultar última versión Baileys, usando default:', verErr.message);
    }

    sock = makeWASocket(waSocketOpts);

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

app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  if (String(password || '').trim() !== ACCESS_PASSWORD) {
    return res.status(401).json({ ok: false, error: 'Contraseña incorrecta.' });
  }
  const token = signToken({ role: 'seller', iat: Date.now() });
  res.json({ ok: true, token });
});

app.get('/api/auth/check', requireAuth, (req, res) => {
  res.json({ ok: true });
});

app.get('/api/whatsapp/status', requireAuth, (req, res) => {
  res.json(waState);
});

app.post('/api/whatsapp/logout', requireAuth, async (req, res) => {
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

app.post('/api/whatsapp/send', requireAuth, async (req, res) => {
  try {
    if (!sock || waState.status !== 'connected') {
      return res.status(400).json({
        ok: false,
        error: 'WhatsApp no está conectado. Escanea el código QR primero.'
      });
    }

    const { phone, imageBase64, caption } = req.body || {};
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('5757') && digits.length === 14) {
      digits = digits.slice(2);
    }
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
    } catch (checkErr) {
      console.warn('onWhatsApp falló, usando JID estándar:', checkErr.message);
    }

    try {
      await sock.sendMessage(targetJid, {
        image: imgBuffer,
        mimetype: 'image/png',
        caption: caption || ''
      });
      return res.json({ ok: true, jid: targetJid });
    } catch (imgErr) {
      console.error('Error enviando imagen Baileys, intentando solo texto:', imgErr);
      try {
        await sock.sendMessage(targetJid, { text: caption || '' });
        return res.json({
          ok: true,
          jid: targetJid,
          fallbackTextOnly: true,
          warning: imgErr.message || 'No se pudo adjuntar la imagen'
        });
      } catch (txtErr) {
        console.error('Error enviando texto fallback:', txtErr);
        throw imgErr;
      }
    }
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
