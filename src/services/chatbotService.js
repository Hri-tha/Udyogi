// src/services/chatbotService.js
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from './firebase';

export async function askUdyogiBot(messages, language) {
  const fns = getFirebaseFunctions();
  if (!fns) throw new Error('Functions not ready');
  const call = httpsCallable(fns, 'udyogiChat', { timeout: 30000 });
  try {
    const res = await call({ messages, language });
    const reply = res?.data?.reply;
    if (!reply) throw new Error('Empty reply');
    return reply;
  } catch (e) {
    // Log the REAL reason so you can see it in the Metro terminal.
    console.error('udyogiChat error:', e?.code, e?.message);
    const err = new Error(e?.message || 'Chat failed');
    err.code = e?.code || 'unknown';
    throw err;
  }
}
