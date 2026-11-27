'use strict';

const { randomInt } = require('../utils');

const say = (ctx, text, mentions) =>
  ctx.sock.sendMessage(ctx.from, { text, mentions }, { quoted: ctx.msg });

module.exports = {
  ping: async (ctx) => {
    const start = Date.now();
    await say(ctx, '🏓');
    await say(ctx, `🏓 ${Date.now() - start}ms`);
  },
  marry: (ctx) => say(ctx, `مبروك يا @${ctx.sender.split('@')[0]} اتجوزت نفسك 😂🎉`, [ctx.sender]),
  beautyRate: (ctx) => {
    const rate = randomInt(0, 100);
    return say(ctx, `📊 *جمالك:* ${rate}%\n${rate > 70 ? '🔥 انت جامد!' : rate > 40 ? '👍 ماشي حالك' : '😅 شد حيلك'}`, [ctx.sender]);
  },
  loveRate: (ctx) => {
    const rate = randomInt(0, 100);
    return say(ctx, `❤️ *نسبة الحب:* ${rate}%\n${rate > 70 ? '😍 حب كبير!' : rate > 40 ? '💕 حب متوسط' : '💔 محتاج تشتغل على نفسك'}`, [ctx.sender]);
  },
  help: (ctx) => say(ctx,
    '📋 *قائمة الأوامر*\n\n' +
    '.اوامر - القائمة دي\n.بنج - سرعة البوت\n.جوزني - زواج وهمي\n.جمالي - تقييم جمالك\n.حب - نسبة الحب\n\n' +
    '*للأدمن:*\n.انطر @حد - طرد\n.رفاعي @حد - رفع مشرف\n.شدفيه @حد - شيل مشرف\n' +
    '.قفل / .فتح - قفل وفتح الجروب\n.منشن - منشن للكل\n.مسح - ريبلاي على رسالة لمسحها\n' +
    '.اسم_جروب <الاسم>\n.وصف_جروب <الوصف>\n.منع_روابط تشغيل|ايقاف\n\n' +
    '*أصوات (من غير نقطة):* بتيجي، ععع، وه، ترو'),
};
