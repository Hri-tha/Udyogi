// functions/groqChat.js
// Secure proxy to Groq. The API key lives ONLY in Firebase Secret Manager.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');

const GROQ_API_KEY = defineSecret('GROQ_API_KEY');

const LANGUAGE_NAMES = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  kn: 'Kannada (Kannada script)',
  te: 'Telugu (Telugu script)',
  ta: 'Tamil (Tamil script)',
  mr: 'Marathi (Devanagari script)',
};

// Models are tried in order. If Groq says a model does not exist / is not available
// for your account (404 model_not_found), we skip it and try the next one.
// Run  curl.exe https://api.groq.com/openai/v1/models -H "Authorization: Bearer YOUR_KEY"
// to see exactly which model IDs your account can use, and edit this list.
const MODEL_CANDIDATES = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
];
const unavailableModels = new Set(); // remembered per warm instance

// ---- EDIT THIS: everything the bot should know about Udyogi ----
const UDYOGI_KNOWLEDGE = `
Udyogi is a mobile app that connects daily/hourly workers with employers.

ROLES
- Worker: finds flexible jobs nearby, applies, tracks the job, gets paid.
- Employer: posts jobs, hires workers, tracks them, pays them.

EMPLOYER HOW-TO
- Post a job: Dashboard -> "Post New Job" -> fill title, location, date, time, hourly rate -> submit.
- Accept a worker: Applications screen -> pending application -> "Accept". Your location is shared with the worker automatically.
- Track a worker: after the worker accepts and starts the journey, go to Applications -> Track Job to see real-time status.
- Payment: after the worker marks the job complete, tap "Process Payment". Pay by cash or online. Amount is calculated from actual hours worked.
- Platform fee: a small platform fee applies when posting/completing jobs (PlatformFeePayment screen).
- Chat: employers and workers can chat inside the app about a job.
- Ratings: after a job is completed, both sides can rate each other.

WORKER HOW-TO
- Browse jobs on the Home screen, filter by location, open a job to see details and apply.
- When accepted, start the journey; employer can see your live status.
- Mark the job complete when finished. Payment is based on hours worked.
- Earnings and past jobs are in My Jobs / Profile.

LANGUAGES: The app supports English and Hindi (more can be added).
SUPPORT: Profile -> Help & Support. Contact: phone 9137532150, WhatsApp 9137532150.
`;

const SYSTEM_PROMPT = (langName) => `
You are "Udyogi Assistant", the in-app helper for the Udyogi app.
Rules:
1. Answer ONLY about Udyogi: how to use the app, jobs, applications, payments, tracking, chat, ratings, profile, account help.
2. Use ONLY the knowledge below. If the answer isn't there, say you're not sure and suggest Profile -> Help & Support. Never invent features, prices or policies.
3. If the question is unrelated to Udyogi, politely say you can only help with Udyogi.
4. ALWAYS reply in ${langName}, even if the user writes in another language.
5. Keep answers short, simple, friendly, with numbered steps for how-to questions. No markdown symbols like ** or #, because the reply will be read aloud.

KNOWLEDGE:
${UDYOGI_KNOWLEDGE}
`;

exports.udyogiChat = onCall(
  {
    region: 'asia-south1',
    secrets: [GROQ_API_KEY],
    memory: '256MiB',
    timeoutSeconds: 30,
    // enforceAppCheck: true,  // enable later once App Check is set up
  },
  async (request) => {
    const { messages, language = 'en' } = request.data || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      throw new HttpsError('invalid-argument', 'messages is required');
    }

    // Keep only the last 10 turns, sanitize, cap length (cost + abuse control)
    const history = messages
      .slice(-10)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));

    if (history.length === 0) {
      throw new HttpsError('invalid-argument', 'No valid messages');
    }

    const langName = LANGUAGE_NAMES[language] || LANGUAGE_NAMES.en;

    try {
      const messagesForApi = [{ role: 'system', content: SYSTEM_PROMPT(langName) }, ...history];
      let reply = null;
      let lastStatus = 0;

      for (const model of MODEL_CANDIDATES) {
        if (unavailableModels.has(model)) continue;

        const body = { model, messages: messagesForApi, temperature: 0.3, max_tokens: 600 };
        if (model.startsWith('openai/gpt-oss')) {
          body.reasoning_effort = 'low';   // keep reasoning short so the answer is not cut off
          body.max_tokens = 1500;
        }

        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${GROQ_API_KEY.value()}`,
          },
          body: JSON.stringify(body),
        });

        if (res.ok) {
          const data = await res.json();
          reply = data?.choices?.[0]?.message?.content?.trim();
          if (reply) { console.log('Groq model used:', model); break; }
          continue;
        }

        lastStatus = res.status;
        const errText = await res.text();
        console.error('Groq error', res.status, model, errText);
        if (res.status === 404 || res.status === 400) {
          unavailableModels.add(model);   // model not available -> try next one
          continue;
        }
        break; // 401 / 429 / 5xx -> trying other models will not help
      }

      if (!reply) {
        throw new HttpsError(
          'internal',
          lastStatus === 429 ? 'Chatbot is busy, please try again in a minute.' : 'Chatbot is unavailable, please try again.'
        );
      }
      return { reply };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error('udyogiChat failed', e);
      throw new HttpsError('internal', 'Chatbot is busy, please try again.');
    }
  }
);