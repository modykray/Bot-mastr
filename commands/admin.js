'use strict';

// أوامر الأدمن. ctx = { sock, from, msg, isGroup, args, setAntiLink }
const mentionedOf = (msg) => msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];

async function reply(ctx, text, extra = {}) {
  await ctx.sock.sendMessage(ctx.from, { text, ...extra }, { quoted: ctx.msg });
}

function groupOnly(fn) {
  return async (ctx) => {
    if (!ctx.isGroup) return reply(ctx, '❌ الأمر ده في الجروبات بس');
    try { await fn(ctx); } catch (e) { await reply(ctx, `❌ فشل: ${e.message}`); }
  };
}

function participantAction(action, noMention, ok) {
  return groupOnly(async (ctx) => {
    const m = mentionedOf(ctx.msg);
    if (!m.length) return reply(ctx, noMention);
    await ctx.sock.groupParticipantsUpdate(ctx.from, m, action);
    await reply(ctx, `${ok} @${m[0].split('@')[0]}`, { mentions: [m[0]] });
  });
}

module.exports = {
  kick: participantAction('remove', '⚠️ منشن الشخص اللي عايز تطرده', '✅ تم طرد'),
  promote: participantAction('promote', '⚠️ منشن الشخص اللي عايز ترفعه', '✅ تم رفع مشرف'),
  demote: participantAction('demote', '⚠️ منشن الشخص اللي عايز تشيله', '✅ تم شيل من المشرفين'),

  closeGroup: groupOnly(async (ctx) => {
    await ctx.sock.groupSettingUpdate(ctx.from, 'announcement');
    await reply(ctx, '🔒 تم قفل المجموعة (مشرفين بس)');
  }),
  openGroup: groupOnly(async (ctx) => {
    await ctx.sock.groupSettingUpdate(ctx.from, 'not_announcement');
    await reply(ctx, '🔓 تم فتح المجموعة (الكل يكتب)');
  }),

  mentionAll: groupOnly(async (ctx) => {
    const { participants } = await ctx.sock.groupMetadata(ctx.from);
    await reply(ctx, `📢 *منشن للكل*\n\n${participants.map(p => '@' + p.id.split('@')[0]).join(' ')}`,
      { mentions: participants.map(p => p.id) });
  }),

  deleteMsg: groupOnly(async (ctx) => {
    const info = ctx.msg.message?.extendedTextMessage?.contextInfo;
    if (!info?.stanzaId) return reply(ctx, '⚠️ اعمل ريبلاي على الرسالة اللي عايز تمسحها');
    await ctx.sock.sendMessage(ctx.from, {
      delete: { remoteJid: ctx.from, fromMe: false, id: info.stanzaId, participant: info.participant },
    });
  }),

  changeGroupName: groupOnly(async (ctx) => {
    const name = ctx.args.join(' ');
    if (!name) return reply(ctx, '⚠️ اكتب الاسم الجديد');
    await ctx.sock.groupUpdateSubject(ctx.from, name);
    await reply(ctx, `✅ تم تغيير اسم المجموعة لـ: ${name}`);
  }),
  changeGroupDesc: groupOnly(async (ctx) => {
    const desc = ctx.args.join(' ');
    if (!desc) return reply(ctx, '⚠️ اكتب الوصف الجديد');
    await ctx.sock.groupUpdateDescription(ctx.from, desc);
    await reply(ctx, '✅ تم تغيير وصف المجموعة');
  }),

  // .منع_روابط تشغيل | .منع_روابط ايقاف  (لكل جروب لوحده)
  antiLink: groupOnly(async (ctx) => {
    const arg = (ctx.args[0] || '').trim();
    if (['تشغيل', 'on'].includes(arg)) {
      ctx.setAntiLink(ctx.from, true);
      return reply(ctx, '✅ *تم تفعيل منع الروابط* في الجروب ده\n👑 الأدمن معفيين');
    }
    if (['ايقاف', 'إيقاف', 'off'].includes(arg)) {
      ctx.setAntiLink(ctx.from, false);
      return reply(ctx, '❌ تم إيقاف منع الروابط في الجروب ده');
    }
    await reply(ctx, `منع الروابط دلوقتي: ${ctx.antiLinkOn ? 'شغال ✅' : 'واقف ❌'}\nاستخدم: .منع_روابط تشغيل  أو  .منع_روابط ايقاف`);
  }),
};
