'use strict';

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  isJidBroadcast,
  makeCacheableSignalKeyStore,
  Browsers,
} = require('@whiskeysockets/baileys');

const { Boom } = require('@hapi/boom');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const http = require('http');

const admin = require('./commands/admin');
const fun = require('./commands/fun');

// ─── إعدادات البوت ──────────────────────────────────────────
const BOT_NUMBER = process.env.BOT_NUMBER || '201044013292';

const AUTH_FOLDER = process.env.AUTH_FOLDER || path.join(__dirname, 'auth_info');
const ASSETS_FOLDER = path.join(__dirname, 'assets');
const DATA_FOLDER = path.join(__dirname, 'data');
const ANTILINK_FILE = path.join(DATA_FOLDER, 'antilink.json');

const logger = pino({ level: 'silent' });

function isBotJid(jid) {
  return !!jid && jid.split('@')[0].split(':')[0] === BOT_NUMBER;
}

// ─── إسكات الضجيج ──────────────────────────────────────────────
const NOISE = ['Closing session', 'Closing open session', 'SessionEntry', 'registrationId',
               'currentRatchet', 'ephemeralKeyPair', 'lastRemoteEphemeralKey', 'indexInfo',
               'pendingPreKey', '_chains', 'baseKey', 'rootKey', 'privKey', 'pubKey'];

const _origWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  const s = typeof chunk === 'string' ? chunk : chunk?.toString?.() || '';
  if (NOISE.some(n => s.includes(n))) return true;
  return _origWrite(chunk, ...rest);
};

const _origLog = console.log;
console.log = (...args) => {
  const s = String(args[0] ?? '');
  if (NOISE.some(n => s.includes(n))) return;
  _origLog(...args);
};

// ─── منع الروابط (لكل جروب لوحده، يتحفظ في data/antilink.json) ───
// الافتراضي: شغال في كل الجروبات. الأدمن بيقفله بـ .منع_روابط ايقاف
fs.mkdirSync(DATA_FOLDER, { recursive: true });
let antiLinkOff = {};
try { antiLinkOff = JSON.parse(fs.readFileSync(ANTILINK_FILE, 'utf8')); } catch { antiLinkOff = {}; }

const isAntiLinkOn = (groupJid) => !antiLinkOff[groupJid];
function setAntiLink(groupJid, on) {
  if (on) delete antiLinkOff[groupJid]; else antiLinkOff[groupJid] = true;
  try { fs.writeFileSync(ANTILINK_FILE, JSON.stringify(antiLinkOff, null, 2)); }
  catch (e) { console.error('❌ فشل حفظ إعداد منع الروابط:', e.message); }
}

// من غير الفلاج g عشان .test() ميتغيرش بين المرات
const URL_REGEX = /(https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|net|org|io|me|co|tv|gg|xyz|info|app|link|ly|be)\b\S*)/i;

// ─── الأصوات (من غير نقطة) مع كول داون دقيقة لكل صوت ──────────
const VOICES = {
  'بتيجي': 'bt7.m4a',
  'ععع': 'aaa3.m4a',
  'وه': 'T3.m4p',
  'ترو': 'Ym3.m4a',
};
const lastAudioTimes = {};

async function sendAudio(sock, from, word) {
  const now = Date.now();
  if (now - (lastAudioTimes[word] || 0) < 60000) return;
  lastAudioTimes[word] = now;
  const audioPath = path.join(ASSETS_FOLDER, VOICES[word]);
  if (!fs.existsSync(audioPath)) return;
  try {
    await sock.sendMessage(from, { audio: { url: audioPath }, mimetype: 'audio/mp4', ptt: true });
  } catch (e) {
    console.error('❌ فشل إرسال الصوت:', e.message);
  }
}

// ─── التحقق من الأدمن ──────────────────────────────────────────
const adminCache = new Map();

async function isUserAdmin(sock, groupJid, participantJid) {
  try {
    const cacheKey = `${groupJid}_${participantJid}`;
    if (adminCache.has(cacheKey)) {
      return adminCache.get(cacheKey);
    }

    const groupMetadata = await sock.groupMetadata(groupJid);
    const admins = groupMetadata.participants
      .filter(p => p.admin === 'admin' || p.admin === 'superadmin')
      .map(p => p.id);
    
    const isAdmin = admins.includes(participantJid);
    adminCache.set(cacheKey, isAdmin);
    setTimeout(() => adminCache.delete(cacheKey), 5 * 60 * 1000);
    
    return isAdmin;
  } catch (error) {
    console.error('خطأ في التحقق من الأدمن:', error.message);
    return false;
  }
}

// ─── الأوامر (بنقطة) ───────────────────────────────────────
const ADMIN_COMMANDS = {
  '.انطر': admin.kick,
  '.رفاعي': admin.promote,
  '.شدفيه': admin.demote,
  '.قفل': admin.closeGroup,
  '.فتح': admin.openGroup,
  '.منشن': admin.mentionAll,
  '.مسح': admin.deleteMsg,
  '.اسم_جروب': admin.changeGroupName,
  '.وصف_جروب': admin.changeGroupDesc,
  '.منع_روابط': admin.antiLink,
};
const PUBLIC_COMMANDS = {
  '.اوامر': fun.help,
  '.بنج': fun.ping,
  '.جوزني': fun.marry,
  '.جمالي': fun.beautyRate,
  '.حب': fun.loveRate,
};

async function handleMessage(sock, msg) {
  if (!msg.message) return;
  if (isJidBroadcast(msg.key.remoteJid)) return;

  const from = msg.key.remoteJid;
  const isGroup = !!from?.endsWith('@g.us');
  const sender = msg.key.fromMe ? `${BOT_NUMBER}@s.whatsapp.net`
                                : (isGroup ? msg.key.participant : from);

  const text = (msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                msg.message.videoMessage?.caption || '').trim();
  if (!text) return;

  if (VOICES[text]) return sendAudio(sock, from, text);
  if (!text.startsWith('.')) return;

  const parts = text.split(/\s+/);
  const command = parts[0].toLowerCase();
  const args = parts.slice(1);
  const ctx = {
    sock, msg, from, sender, isGroup, args,
    antiLinkOn: isGroup && isAntiLinkOn(from),
    setAntiLink,
  };

  if (PUBLIC_COMMANDS[command]) return PUBLIC_COMMANDS[command](ctx);

  if (ADMIN_COMMANDS[command]) {
    const allowed = msg.key.fromMe || isBotJid(sender) ||
      (isGroup && await isUserAdmin(sock, from, sender));
    if (!allowed) {
      return sock.sendMessage(from, { text: '⛔ الأمر ده للأدمن بس' }, { quoted: msg });
    }
    console.log(`[BOT] ${sender?.split('@')[0]} → ${command}`);
    return ADMIN_COMMANDS[command](ctx);
  }
}

// ─── منع الروابط ───────────────────────────────────────────
async function checkLink(sock, m) {
  const from = m.key.remoteJid;
  if (!from?.endsWith('@g.us')) return;          // في الجروبات بس
  if (!isAntiLinkOn(from)) return;               // مقفول للجروب ده
  const sender = m.key.participant;
  if (m.key.fromMe || isBotJid(sender)) return;

  const body = m.message?.conversation ||
               m.message?.extendedTextMessage?.text ||
               m.message?.imageMessage?.caption ||
               m.message?.videoMessage?.caption || '';
  if (!URL_REGEX.test(body)) return;
  if (await isUserAdmin(sock, from, sender)) return;

  try {
    await sock.sendMessage(from, {
      delete: { remoteJid: from, fromMe: false, id: m.key.id, participant: sender },
    });
    await sock.sendMessage(from, {
      text: '🚫 *تم حذف الرابط*\n📌 ممنوع إرسال روابط\n👑 الأدمن فقط مسموح لهم',
    });
    console.log(`🗑 تم حذف رابط من ${sender?.split('@')[0]}`);
  } catch (err) {
    console.error('❌ فشل حذف الرابط:', err.message);
  }
}

// ─── البوت الأساسي ──────────────────────────────────────────
let lastPairAt = 0; // وقت آخر كود ربط اتطلب (عشان منطلبش كود جديد كل شوية ونبوّظ القديم)
let stopped = false; // بيبقى true لو الجلسة اتفصلت (loggedOut)

async function startBot() {
  if (stopped) return;
  fs.mkdirSync(AUTH_FOLDER, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const { version } = await fetchLatestBaileysVersion();

  console.log(`\n🚀 جاري الاتصال... واتساب: ${version.join('.')}`);
  console.log(`🤖 رقم البوت: ${BOT_NUMBER}`);

  const sock = makeWASocket({
    version, logger,
    browser: Browsers.ubuntu('Chrome'),
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !sock.authState.creds.registered && Date.now() - lastPairAt > 170000) {
      lastPairAt = Date.now();
      try {
        const code = await sock.requestPairingCode(BOT_NUMBER);
        const display = String(code).replace(/(.{4})/g, '$1-').slice(0, -1);
        console.log('\n╔══════════════════════════════════════╗');
        console.log(`║   🔑  كود الربط : ${display.padEnd(12)}  ║`);
        console.log('╚══════════════════════════════════════╝');
        console.log(`⏱ الكود اتطلب ${new Date().toISOString()} - اكتبه في واتساب خلال دقيقتين`);
      } catch (err) {
        console.error('❌ فشل الكود:', err.message);
      }
    }

    if (connection === 'open') {
      console.log(`✅ البوت متصل! +${sock.user?.id?.split(':')[0]}`);
    }

    if (connection === 'close') {
      const errCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
      console.log(`⚠️ انقطع الاتصال (${errCode})`);
      if (errCode === DisconnectReason.loggedOut) {
        stopped = true;
        console.error('🛑 الجلسة اتفصلت (loggedOut). البوت وقف.');
        console.error('👉 امسح مجلد auth_info وشغّل البوت تاني (npm start) واعمل ربط جديد بالكود.');
        return;
      }
      setTimeout(() => startBot().catch(e => console.error('خطأ في إعادة الاتصال:', e.message)), 5000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      try {
        await checkLink(sock, m);
        await handleMessage(sock, m);
      } catch (e) {
        console.error('خطأ:', e.message);
      }
    }
  });
}

// ─── تشغيل البوت ────────────────────────────────────────────
console.log(`🤖 بوت واتساب - ${BOT_NUMBER}`);

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('🤖 البوت شغال');
}).listen(PORT, () => console.log(`✅ بورت مفتوح على ${PORT}`));

startBot().catch(e => {
  console.error('خطأ فادح:', e.message);
  setTimeout(() => startBot().catch(() => {}), 5000);
});

process.on('uncaughtException', e => console.error('uncaught:', e.message));
process.on('unhandledRejection', e => console.error('rejection:', String(e)));
