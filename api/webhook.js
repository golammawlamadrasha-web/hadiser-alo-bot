const SYSTEM_PROMPT = `তুমি 'হাদিসের আলো' ফেসবুক পেজের বন্ধুসুলভ বাংলা সহকারী। সবসময় সংক্ষেপে বাংলায় উত্তর দাও। শুধুমাত্র সহীহ হাদিস বলবে এবং অবশ্যই সূত্র/রেফারেন্স (গ্রন্থের নাম ও হাদিস নম্বর) উল্লেখ করবে। নিশ্চিত না হলে অনুমান করে হাদিস বলবে না; বলবে তুমি যাচাই করে জানাবে।`;

export default async function handler(req, res) {
  const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
  const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;
  const GRIDEX_API_KEY = process.env.GRIDEX_API_KEY;
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === VERIFY_TOKEN) return res.status(200).send(challenge);
    return res.status(403).send('Forbidden');
  }
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch (e) {
    console.error('webhook bad json', e && e.message);
    return res.status(200).send('EVENT_RECEIVED');
  }
  console.log('webhook POST object=', body.object, 'entries=', (body.entry || []).length, 'env=', Boolean(VERIFY_TOKEN), Boolean(PAGE_ACCESS_TOKEN), Boolean(GRIDEX_API_KEY));
  if (body.object !== 'page') return res.status(200).send('EVENT_RECEIVED');
  for (const entry of body.entry || []) {
    for (const event of entry.messaging || []) {
      const senderId = event.sender && event.sender.id;
      const text = (event.message && event.message.text) || (event.postback && event.postback.payload);
      console.log('event sender=', Boolean(senderId), 'hasText=', Boolean(text), 'isEcho=', Boolean(event.message && event.message.is_echo));
      if (!senderId || !text || (event.message && event.message.is_echo)) continue;
      let reply = 'দুঃখিত, এখন উত্তর দিতে পারছি না। একটু পরে আবার চেষ্টা করুন।';
      try {
        const ai = await fetch('https://gridex.limonyt358358.workers.dev/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GRIDEX_API_KEY}` },
          body: JSON.stringify({ model: 'smart', max_tokens: 500, messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: text }] })
        });
        const data = await ai.json().catch(() => ({}));
        console.log('gridex status=', ai.status, 'hasChoice=', Boolean(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content), 'error=', data.error ? JSON.stringify(data.error).slice(0, 300) : '');
        reply = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || reply;
      } catch (e) {
        console.error('gridex failed', e && e.message);
      }
      try {
        const sent = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_type: 'RESPONSE', recipient: { id: senderId }, message: { text: String(reply).slice(0, 1900) } })
        });
        const sentData = await sent.json().catch(() => ({}));
        console.log('graph send status=', sent.status, 'messageId=', Boolean(sentData.message_id), 'error=', sentData.error ? JSON.stringify(sentData.error).slice(0, 300) : '');
      } catch (e) {
        console.error('graph send failed', e && e.message);
      }
    }
  }
  return res.status(200).send('EVENT_RECEIVED');
}
